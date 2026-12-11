# 开发与部署

## 本地开发

需要 Node.js 24、pnpm 10 和 Docker。

1. 启动本地开发数据库（Compose 的 `local-db` profile，映射到 55438 端口）：

   ```powershell
   docker compose --profile local-db up -d --wait postgres
   ```

2. 安装依赖、建表、启动后端：

   ```powershell
   Copy-Item .env.example .env
   pnpm install --frozen-lockfile
   pnpm db:migrate
   pnpm build
   pnpm dev:server
   ```

   后端在 3000 端口，同时托管前端构建产物，打开 <http://127.0.0.1:3000>。

3. 需要前端热更新时，在另一个终端运行 `pnpm dev`，打开 Vite 显示的地址。Vite 会把 `/api` 和 `/socket.io` 转给 3000 端口；后端在别的端口时，用环境变量 `API_PROXY_TARGET` 指定。

本机模拟四人联机时，每个玩家用一个独立的浏览器会话（不同浏览器或无痕窗口）。

也可以全部用 Docker 跑：

```powershell
docker compose --profile local-db up -d --wait postgres
docker compose build app
docker compose --profile local-db run --rm app node src/migrate.ts
docker compose --profile local-db up -d --wait app
```

## 检查与测试

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

服务端集成测试需要一个本机 PostgreSQL：把 `TEST_DATABASE_URL` 设成它的连接串再运行 `pnpm test`。测试只接受回环地址，每次新建一个独立 schema，结束后删除；没设这个变量时会跳过。

```powershell
$env:TEST_DATABASE_URL = 'postgresql://USER:PASSWORD@127.0.0.1:55438/DATABASE'
pnpm test
```

## 线上部署

### 自动部署

推送到 `main` 后，`.github/workflows/deploy.yml` 依次执行：

1. 代码检查与测试（自带临时 PostgreSQL，服务端集成测试也会跑）。
2. 构建镜像，推送到 GHCR（`ghcr.io/bitdan/skill-mahjong:<提交号>`）。
3. SSH 到服务器：改写 `.env` 里的镜像版本 → 拉取镜像 → 执行数据库迁移 → 重启容器 → 清理旧镜像。
4. 请求 `/api/health` 确认服务正常。

GitHub 仓库 Secrets：`DEPLOY_HOST`、`DEPLOY_USER`、`DEPLOY_SSH_KEY`（私钥全文）。拉取镜像用工作流自带的临时令牌。

### 服务器准备（只需一次）

1. **数据库**：在服务器的 PostgreSQL 里执行 `deploy/init-database.sql`，建库 `skill_mahjong` 和同名账号。这个账号是库的所有者，建表迁移和日常运行都用它。
2. **应用目录**：在 `/docker/skill-mahjong/` 放 `deploy/docker-compose.yml`，再按 `deploy/.env.example` 写 `.env` 并 `chmod 600`：
   - `DATABASE_URL`：数据库连接串。应用加入数据库所在的 Docker 网络，用容器名连接，不走公网。
   - `PUBLIC_ORIGIN`：浏览器实际访问的地址，例如 `https://mahjong.linger.host`，末尾不带斜杠。后端用它校验请求来源，填错会导致加入房间和实时连接被拒。
   - `TRUST_PROXY`：反向代理进入容器时的地址（宿主机网络上的 nginx 填 Docker 网络的网关），用于按真实访客 IP 限流。
3. **nginx**：把站点反向代理到 `127.0.0.1:3000`，并开启 WebSocket（转发 `Upgrade` 和 `Connection` 请求头），`proxy_read_timeout` 设长一些。实时同步走 `/socket.io/`。
4. **HTTPS**：用 certbot 的 webroot 方式签发 Let's Encrypt 证书。80 端口单独放行 `/.well-known/acme-challenge/`，其余请求跳转 HTTPS。系统自带的 `certbot.timer` 会自动续期；在 `/etc/letsencrypt/renewal-hooks/deploy/` 放一个脚本，把新证书复制到 nginx 挂载的证书目录并执行 `nginx -s reload`。PWA 的安装和离线功能只在 HTTPS 下可用。

### 房间数据

- 房间、座位、对局和每一步操作都存在 PostgreSQL，服务器重启或重新部署后会自动恢复。
- 没人在线又 2 小时没有操作的房间标记为关闭，数据保留；房主解散的房间会连同数据一起删除。
- 规则版本（`apps/server/src/store.ts` 的 `RULES_VERSION`）升级后，正在进行的旧对局会回到大厅。
