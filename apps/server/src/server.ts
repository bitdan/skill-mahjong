import { existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify, { LogController } from 'fastify'
import { Server } from 'socket.io'
import { cards } from '@skill-mahjong/cards'
import { GameRuleError } from '@skill-mahjong/core'
import { commandSchema, createRoomSchema, joinRoomSchema } from '@skill-mahjong/shared'
import type { RoomRemoval, RoomSnapshot, SnapshotAck } from '@skill-mahjong/shared'
import { RoomError, RoomService, roomCode, seatToken } from './rooms.ts'
import type { Identity } from './rooms.ts'
import type { PostgresRoomStore } from './store.ts'

type Ack = (result: SnapshotAck) => void
type ErrorAck = Extract<SnapshotAck, { ok: false }>
type ClientEvents = {
  command: (command: unknown, ack: Ack) => void
  snapshot: (ack: Ack) => void
}
type ServerEvents = { snapshot: (snapshot: RoomSnapshot) => void; removed: (removal: RoomRemoval) => void }

interface ServerOptions {
  store: PostgresRoomStore
  logger?: boolean
  trustProxy?: string
  publicOrigin?: string
  webDist?: string
}

const MAX_PAYLOAD = 8_192

class RateLimit {
  private readonly entries = new Map<string, { count: number; expiresAt: number }>()
  private sweepAt = 0

  take(key: string, limit: number, duration: number) {
    const now = Date.now()
    if (now >= this.sweepAt) {
      for (const [entryKey, entry] of this.entries) {
        if (entry.expiresAt <= now) this.entries.delete(entryKey)
      }
      this.sweepAt = now + 15_000
    }
    const previous = this.entries.get(key)
    if (previous && previous.expiresAt > now) {
      if (previous.count >= limit) return false
      previous.count++
    } else {
      if (this.entries.size >= 10_000) return false
      this.entries.set(key, { count: 1, expiresAt: now + duration })
    }
    return true
  }
}

function failure(code: string, message: string): ErrorAck {
  return { ok: false, code, message }
}

function serverError() {
  return failure('server_unavailable', '服务暂不可用，请稍后重试')
}

function asBody<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } }, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new RoomError('invalid_input', '请检查请求参数', 400)
  return result.data
}

function allowedOrigin(origin: string | undefined, host: string | undefined, protocol: string, configured?: string) {
  if (origin === undefined) return true
  if (!host && !configured) return false
  try {
    const expected = configured ?? new URL(`${protocol}://${host}`).origin
    return origin === expected
  } catch {
    return false
  }
}

function checkOrigin(value: string | undefined) {
  if (!value) return
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value) {
    throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin with no trailing slash or path')
  }
  return url.origin
}

export function createServer({ store, logger = true, trustProxy, publicOrigin, webDist }: ServerOptions) {
  const origin = checkOrigin(publicOrigin)
  const webRoot = webDist && existsSync(join(webDist, 'index.html')) ? webDist : undefined
  const app = Fastify({
    logger,
    trustProxy,
    bodyLimit: MAX_PAYLOAD,
    logController: new LogController({ disableRequestLogging: true }),
  })
  const httpRate = new RateLimit()
  const socketRate = new RateLimit()
  const rooms = new RoomService(store, () => { app.log.error('Counter timeout failed; retry scheduled') })
  const io = new Server<ClientEvents, ServerEvents, object, Identity>(app.server, {
    serveClient: false,
    maxHttpBufferSize: MAX_PAYLOAD,
    connectTimeout: 8_000,
    allowRequest: (request, callback) => {
      const protocol = 'encrypted' in request.socket && request.socket.encrypted ? 'https' : 'http'
      const allowed = allowedOrigin(request.headers.origin, request.headers.host, protocol, origin)
      if (!allowed) {
        callback('Origin rejected', false)
      } else {
        const admitted = socketRate.take(`transport:${request.socket.remoteAddress ?? 'unknown'}`, 240, 60_000)
        callback(admitted ? null : 'Too many requests', admitted)
      }
    },
  })

  function handleFailure(error: unknown) {
    if (error instanceof RoomError || error instanceof GameRuleError) return failure(error.code, error.message)
    app.log.error('Room operation failed')
    return serverError()
  }

  app.addHook('onReady', async () => {
    await store.checkConnection()
    rooms.start()
  })

  app.addHook('preClose', async () => {
    io.disconnectSockets(true)
    io.engine.close()
    await rooms.close()
  })

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-content-type-options', 'nosniff')
    reply.header('referrer-policy', 'no-referrer')
    const path = request.url.split('?')[0]
    if (path !== '/api' && !path?.startsWith('/api/')) return
    reply.header('cache-control', 'no-store')
    if (!allowedOrigin(request.headers.origin, request.host, request.protocol, origin)) {
      return reply.code(403).send(failure('origin_rejected', '请求来源不受信任'))
    }
    const isMutation = request.method !== 'GET'
    if (!httpRate.take(`${isMutation ? 'write' : 'read'}:${request.ip}`, isMutation ? 45 : 240, 60_000)) {
      return reply.code(429).header('retry-after', '60').send(failure('rate_limited', '请求太频繁，请稍后重试'))
    }
  })

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof RoomError) return reply.code(error.status).send(handleFailure(error))
    if (error instanceof GameRuleError) return reply.code(400).send(handleFailure(error))
    if (error && typeof error === 'object' && 'statusCode' in error
      && typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send(failure('invalid_request', '请求无效'))
    }
    return reply.code(503).send(handleFailure(error))
  })

  app.get('/api/health', async (_request, reply) => {
    try {
      await store.checkConnection()
      return { ok: true }
    } catch {
      return reply.code(503).send(serverError())
    }
  })
  app.get('/api/cards', () => cards)

  app.post('/api/rooms', async (request, reply) => {
    const body = asBody(createRoomSchema, request.body)
    const admission = await rooms.create(body.nickname, body.settings, body.seat)
    return reply.code(201).send(admission)
  })

  app.post<{ Params: { code: string } }>('/api/rooms/:code/join', async (request) => {
    const body = asBody(joinRoomSchema, request.body)
    return rooms.join(roomCode(request.params.code), body.nickname, body.seat)
  })

  app.get<{ Params: { code: string } }>('/api/rooms/:code', async (request): Promise<SnapshotAck> => {
    const token = seatToken(/^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1])
    const snapshot = await rooms.refresh(roomCode(request.params.code), { token })
    return { ok: true, snapshot }
  })

  if (webRoot) {
    app.register(fastifyStatic, {
      root: webRoot,
      index: 'index.html',
      dotfiles: 'deny',
      cacheControl: false,
      setHeaders(response, absolutePath) {
        if (absolutePath.endsWith('index.html') || absolutePath.endsWith('sw.js')) {
          response.setHeader('cache-control', 'no-cache')
        } else if (/[\\/]assets[\\/]/.test(absolutePath)) {
          // 文件名带内容哈希，内容变了名字就变，可以放心长期缓存
          response.setHeader('cache-control', 'public, max-age=31536000, immutable')
        } else {
          response.setHeader('cache-control', 'public, max-age=0')
        }
      },
    })
  }
  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0] ?? ''
    const page = !/^\/(api|socket\.io)(\/|$)/.test(path) && extname(path) === ''
    if (webRoot && page && (request.method === 'GET' || request.method === 'HEAD')) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html', { cacheControl: false })
    }
    return reply.code(404).send(failure('not_found', '请求的资源不存在'))
  })

  io.use((socket, next) => {
    void (async () => {
      try {
        if (!socketRate.take(`handshake:${socket.handshake.address}`, 120, 60_000)) {
          throw new RoomError('rate_limited', '连接太频繁，请稍后重试', 429)
        }
        const { roomCode: code, token } = socket.handshake.auth
        socket.data = await rooms.authenticate(roomCode(code), seatToken(token))
        next()
      } catch (error) {
        const detail = handleFailure(error)
        next(Object.assign(new Error(detail.message), { data: detail }))
      }
    })()
  })

  io.on('connection', (socket) => {
    const identity = socket.data
    const key = `${identity.code}:${identity.seat}`
    const accept = (ack: Ack) => {
      if (typeof ack !== 'function') return false
      if (socketRate.take(key, 90, 60_000)) return true
      ack(failure('rate_limited', '操作太频繁，请稍后重试'))
      return false
    }
    socket.on('command', (input, ack) => {
      if (!accept(ack)) return
      const result = commandSchema.safeParse(input)
      if (!result.success) {
        ack(failure('invalid_input', '请检查操作参数'))
        return
      }
      void rooms.command(identity, result.data).then(ack, (error: unknown) => ack(handleFailure(error)))
    })
    socket.on('snapshot', (ack) => {
      if (!accept(ack)) return
      void rooms.refresh(identity.code, identity).then(
        (snapshot) => ack({ ok: true, snapshot }),
        (error: unknown) => ack(handleFailure(error)),
      )
    })
    void rooms.watch(identity, socket.id, (snapshot) => { socket.emit('snapshot', snapshot) }, (removal) => {
      socket.emit('removed', removal)
      socket.disconnect(true)
    })
      .catch(() => { socket.disconnect(true) })
    socket.on('disconnect', () => {
      void rooms.unwatch(identity.code, socket.id).catch(() => { app.log.error('Seat presence update failed') })
    })
  })

  return app
}
