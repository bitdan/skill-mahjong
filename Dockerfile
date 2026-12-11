FROM node:24-bookworm-slim AS workspace
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/cards/package.json packages/cards/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/shared/package.json packages/shared/package.json

FROM workspace AS web-build
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY apps/web/ apps/web/
COPY packages/ packages/
RUN pnpm build

FROM workspace AS runtime
ENV NODE_ENV=production
RUN pnpm --filter @skill-mahjong/server... install --prod --frozen-lockfile
COPY apps/server/src/ apps/server/src/
COPY apps/server/migrations/ apps/server/migrations/
COPY packages/ packages/
COPY --from=web-build /app/apps/web/dist/ apps/web/dist/
WORKDIR /app/apps/server
USER node
EXPOSE 3000
CMD ["node", "src/main.ts"]
