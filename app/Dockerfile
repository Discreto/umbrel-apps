# syntax=docker/dockerfile:1
# MyFinances: one container (Node + Hono API serving the built React app), data in /data.
# Multi-arch: docker buildx build --platform linux/amd64,linux/arm64 …
# Base image: pin it by digest (CLAUDE.md A03-4) with ../scripts/pin-images.sh, which rewrites this line
# to node:22-bookworm-slim@sha256:<index digest>; Dependabot then keeps the digest current.
ARG NODE_IMAGE=node:22-bookworm-slim

# 1. Build the web app and bundle the server. Runs on the build machine's own platform (fast,
#    no emulation): the output is plain JavaScript/HTML that works on any architecture.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
COPY vendor/ vendor/
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build -w web && npm run build -w server

# 2. The one native dependency (SQLite driver), built for the target platform (amd64 / arm64).
FROM ${NODE_IMAGE} AS deps
WORKDIR /deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund better-sqlite3@11.10.0

# 3. Runtime image: non-root, no build tools, read-only root filesystem friendly (only /data and /tmp are written).
FROM ${NODE_IMAGE}
ENV NODE_ENV=production DATA_DIR=/data PORT=8000 STATIC_DIR=/app/web MIGRATIONS_DIR=/app/drizzle
WORKDIR /app
COPY --from=deps /deps/node_modules ./node_modules
COPY --from=build /src/server/dist/server.mjs ./server.mjs
COPY --from=build /src/server/drizzle ./drizzle
COPY --from=build /src/web/dist ./web
# Install pending Debian security fixes: the base image can lag behind them, and the image scan
# (trivy, fixable High/Critical) blocks the release until they are in.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /data && chown 1000:1000 /data && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /usr/local/lib/node_modules/corepack
USER 1000:1000
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
