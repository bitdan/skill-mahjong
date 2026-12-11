import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { io, type Socket } from 'socket.io-client'
import type { Command, RoomAction, RoomRemoval, RoomSettings, RoomSnapshot, Seat, SnapshotAck } from '@skill-mahjong/shared'
import { newId } from '../lib/id'

const storageKey = 'skill-mahjong-seats-v1'

interface Identity { roomCode: string, token: string }
interface Admission extends Identity { snapshot: RoomSnapshot }
interface ServerEvents { snapshot: (snapshot: RoomSnapshot) => void; removed: (removal: RoomRemoval) => void }
interface ClientEvents { command: (command: Command, respond: (ack: SnapshotAck) => void) => void }

class RequestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function savedIdentities(): Identity[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (Array.isArray(data)) return data.filter((record: unknown): record is Identity =>
      !!record && typeof record === 'object' && 'roomCode' in record && 'token' in record &&
      typeof record.roomCode === 'string' && typeof record.token === 'string')
  } catch { /* The room can still be used for the current page session. */ }
  return []
}

function responseMessage(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return undefined
  if ('message' in value && typeof value.message === 'string') return value.message
  if ('error' in value) return responseMessage(value.error)
  return undefined
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/rooms${path}`, {
    cache: 'no-store', signal: AbortSignal.timeout(8000), ...init,
  })
  const data: unknown = await response.json().catch(() => undefined)
  if (!response.ok || (data && typeof data === 'object' && 'ok' in data && data.ok === false)) {
    throw new RequestError(responseMessage(data) ?? '房间暂时无法访问。', response.status)
  }
  return data as T
}

// 牌局里的操作：不改设置、不动座位，房间版本变了也可以放心重发
const retriable = new Set<RoomAction['type']>(['draw', 'discard', 'show', 'give', 'take', 'place', 'unplace'])

export const useRoomStore = defineStore('room', () => {
  const remembered = shallowRef(savedIdentities())
  const identity = shallowRef<Identity | undefined>(remembered.value[0])
  const snapshot = shallowRef<RoomSnapshot>()
  const error = ref('')
  const network = ref(navigator.onLine)
  const link = ref<'idle' | 'connecting' | 'syncing' | 'connected' | 'disconnected' | 'invalid'>('idle')
  const busy = ref(false)
  // 正在等服务器确认的操作：界面先按它显示结果，确认后以服务器为准
  const pending = shallowRef<RoomAction>()
  const serverOffset = ref(0)
  // 座位被请离、房间关闭时的提示；设备同时忘掉这个房间
  const removal = shallowRef<RoomRemoval>()
  const canSend = computed(() => network.value && link.value === 'connected' && !!snapshot.value && !busy.value)
  let socket: Socket<ServerEvents, ClientEvents> | undefined
  let syncSequence = 0
  let wantConnection = false
  let retryTimeout: number | undefined
  let retryDelay = 500

  let unconfirmed: Command | undefined

  function remember(code: string, updated?: Identity) {
    const recent = [...remembered.value, ...savedIdentities()]
    const byRoom = new Map(recent.map((entry) => [entry.roomCode, entry]))
    byRoom.delete(code)
    remembered.value = [...(updated ? [updated] : []), ...byRoom.values()]
    try {
      localStorage.setItem(storageKey, JSON.stringify(remembered.value))
    } catch { /* The current page still retains its seat. */ }
  }

  // 凭证失效（房间关闭、座位被请离）：忘掉这个房间，首页不再显示「返回房间」
  function invalidate(code: string, reason: RoomRemoval['reason'], message: string) {
    suspend()
    remember(code)
    if (identity.value?.roomCode === code) identity.value = undefined
    snapshot.value = undefined
    unconfirmed = undefined
    link.value = 'invalid'
    error.value = ''
    removal.value = { code, reason, message }
  }

  function closedCode(value: unknown) {
    return !!value && typeof value === 'object' && 'code' in value && value.code === 'room_closed'
  }

  function hasIdentity(code: string): boolean {
    return identity.value?.roomCode === code || remembered.value.some((entry) => entry.roomCode === code)
  }

  function accept(next: RoomSnapshot) {
    if (next.code !== identity.value?.roomCode || (snapshot.value && next.revision < snapshot.value.revision)) return
    if (!snapshot.value || next.revision > snapshot.value.revision || next.serverNow >= snapshot.value.serverNow) {
      snapshot.value = next
      serverOffset.value = next.serverNow - Date.now()
    }
  }

  function closeSocket() {
    ++syncSequence
    window.clearTimeout(retryTimeout)
    retryTimeout = undefined
    retryDelay = 500
    socket?.removeAllListeners()
    socket?.disconnect()
    socket = undefined
    link.value = 'idle'
    busy.value = false
  }

  function retryConnection() {
    if (retryTimeout !== undefined || !wantConnection || !network.value) return
    retryTimeout = window.setTimeout(() => {
      retryTimeout = undefined
      if (wantConnection && network.value) connect()
    }, retryDelay)
    retryDelay = Math.min(retryDelay * 2, 4000)
  }

  async function sync() {
    const session = identity.value
    if (!session || !socket?.connected || !network.value) return
    const sequence = ++syncSequence
    link.value = 'syncing'
    try {
      const result = await request<{ ok: true, snapshot: RoomSnapshot }>(`/${encodeURIComponent(session.roomCode)}`, {
        headers: { Authorization: `Bearer ${session.token}` },
      })
      if (sequence !== syncSequence || session !== identity.value) return
      accept(result.snapshot)
      link.value = socket?.connected ? 'connected' : 'disconnected'
      error.value = ''
    } catch (cause) {
      if (sequence !== syncSequence || session !== identity.value) return
      if (cause instanceof RequestError && cause.status === 410) {
        invalidate(session.roomCode, 'closed', '这个房间已关闭')
      } else if (cause instanceof RequestError && [401, 403, 404].includes(cause.status)) {
        invalidate(session.roomCode, 'kicked', '你在这个房间的座位已失效，可以重新加入')
      } else {
        link.value = 'disconnected'
        error.value = '同步房间失败，请重试。'
      }
    }
  }

  function connect() {
    wantConnection = true
    if (!identity.value || !network.value) return
    if (socket?.connected) { void sync(); return }
    if (socket) { link.value = 'connecting'; socket.connect(); return }
    const session = identity.value
    link.value = 'connecting'
    // 先直接走 WebSocket，省掉长轮询再升级的几次往返；网络不让走 WebSocket 时自动退回长轮询
    socket = io({
      auth: { roomCode: session.roomCode, token: session.token },
      autoConnect: false,
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      // 断线后更快重试：0.3 秒起，最长等 2 秒
      reconnectionDelay: 300,
      reconnectionDelayMax: 2000,
    })
    socket.on('connect', () => {
      window.clearTimeout(retryTimeout)
      retryTimeout = undefined
      retryDelay = 500
      error.value = ''
      // 连上后服务器会立刻推送一次最新状态，收到就能操作；2 秒内没收到再主动拉取
      link.value = 'syncing'
      const sequence = syncSequence
      window.setTimeout(() => { if (sequence === syncSequence && link.value === 'syncing') void sync() }, 2000)
    })
    socket.on('snapshot', (next) => {
      accept(next)
      if (link.value === 'syncing' && socket?.connected) { link.value = 'connected'; error.value = '' }
    })
    socket.on('removed', (notice) => { invalidate(notice.code, notice.reason, notice.message) })
    socket.on('disconnect', (reason) => {
      ++syncSequence
      link.value = 'disconnected'
      if (reason === 'io server disconnect') retryConnection()
    })
    socket.on('connect_error', (cause) => {
      const data: unknown = 'data' in cause ? cause.data : undefined
      if (closedCode(data)) {
        invalidate(session.roomCode, 'closed', '这个房间已关闭')
      } else if (data && typeof data === 'object' && 'code' in data && data.code === 'unauthorized') {
        invalidate(session.roomCode, 'kicked', '你在这个房间的座位已失效，可以重新加入')
      } else {
        link.value = 'disconnected'
        error.value = responseMessage(data) ?? '无法连接房间。恢复网络后可重试。'
        if (data && typeof data === 'object' && 'code' in data && data.code === 'server_unavailable') retryConnection()
      }
    })
    socket.connect()
  }

  function open(code: string) {
    if (identity.value?.roomCode !== code) {
      const saved = remembered.value.find((entry) => entry.roomCode === code)
      if (!saved) return
      closeSocket()
      unconfirmed = undefined
      snapshot.value = undefined
      error.value = ''
      identity.value = saved
      remember(code, saved)
    }
    connect()
  }

  function suspend() {
    wantConnection = false
    closeSocket()
  }

  async function enter(nickname: string, roomCode: string, settings?: RoomSettings, seat?: Seat) {
    if (busy.value || !network.value) return undefined
    busy.value = true
    error.value = ''
    try {
      const session = await request<Admission>(roomCode ? `/${encodeURIComponent(roomCode)}/join` : '', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname, ...(settings ? { settings } : {}), ...(seat !== undefined ? { seat } : {}) }),
      })
      closeSocket()
      unconfirmed = undefined
      snapshot.value = undefined
      removal.value = undefined
      identity.value = { roomCode: session.roomCode, token: session.token }
      remember(session.roomCode, identity.value)
      accept(session.snapshot)
      connect()
      return session.roomCode
    } catch (cause) {
      error.value = cause instanceof RequestError ? cause.message : '无法访问服务器，请稍后重试。'
    } finally {
      busy.value = false
    }
    return undefined
  }

  async function send(action: RoomAction) {
    const current = snapshot.value
    const connection = socket
    if (!canSend.value || !current || !connection?.connected) return false
    busy.value = true
    error.value = ''
    try {
      const gameId = current.game?.id ?? null
      const retry = unconfirmed?.gameId === gameId && JSON.stringify(unconfirmed.action) === JSON.stringify(action) ? unconfirmed : undefined
      const emit = (command: Command) => {
        unconfirmed = command
        return connection.timeout(5000).emitWithAck('command', command).catch((error: unknown) => {
          if (!connection.connected || socket !== connection) throw error
          return connection.timeout(3500).emitWithAck('command', command)
        })
      }
      pending.value = action
      let result = await emit(retry ?? { actionId: newId(), gameId, revision: current.revision, action })
      if (socket !== connection) return false
      // 别人刚好同时操作，房间版本变了：牌局里的操作不依赖版本，按最新状态自动重发一次。
      // 牌还在不在手里、牌堆空没空，服务器照样会检查
      if (!result.ok && result.code === 'stale_revision' && result.snapshot && retriable.has(action.type)) {
        accept(result.snapshot)
        const latest = snapshot.value
        if (latest && (latest.game?.id ?? null) === gameId) {
          result = await emit({ actionId: newId(), gameId, revision: latest.revision, action })
          if (socket !== connection) return false
        }
      }
      unconfirmed = undefined
      if (result.snapshot) accept(result.snapshot)
      if (!result.ok) {
        error.value = responseMessage(result) ?? '操作未通过，请确认当前状态后再试。'
        if (!result.snapshot) await sync()
      }
      return result.ok
    } catch {
      if (socket === connection) {
        await sync()
        error.value = '服务器未及时确认。请检查最新状态，再尝试操作。'
      }
      return false
    } finally {
      pending.value = undefined
      if (socket === connection) busy.value = false
    }
  }

  // 主动离开：服务器上座位空出来，本机忘掉这个房间
  async function leaveRoom() {
    const code = identity.value?.roomCode
    if (!code || !(await send({ type: 'leave' }))) return false
    depart()
    removal.value = undefined
    return true
  }

  async function dissolve() {
    const code = identity.value?.roomCode
    if (!code || !(await send({ type: 'dissolve' }))) return false
    depart()
    removal.value = undefined
    return true
  }

  function depart() {
    suspend()
    if (identity.value) remember(identity.value.roomCode)
    identity.value = remembered.value[0]
    snapshot.value = undefined
    error.value = ''
    unconfirmed = undefined
  }

  function onConnectivityChange() {
    network.value = navigator.onLine
    if (network.value && wantConnection) connect()
    else if (!network.value && socket) {
      ++syncSequence
      socket.disconnect()
      link.value = 'disconnected'
    }
  }

  window.addEventListener('offline', onConnectivityChange)
  window.addEventListener('online', onConnectivityChange)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wantConnection) connect()
  })

  return { identity, snapshot, error, network, link, busy, pending, canSend, serverOffset, removal, hasIdentity, connect, open, suspend, enter, send, depart, leaveRoom, dissolve }
})
