# syntax=docker/dockerfile:1
# Dutch Tax Helper: one container (Node + Hono API serving the built React app), data in /data.
# Multi-arch: docker buildx build --platform linux/amd64,linux/arm64 …

# 1. Build the web app and bundle the server. Runs on the build machine's own platform (fast,
#    no emulation): the output is plain JavaScript/HTML that works on any architecture.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build -w web && npm run build -w server

# 2. Runtime image. The server bundle has no native dependencies, so no node_modules are needed.
FROM node:22-bookworm-slim
ENV NODE_ENV=production DATA_DIR=/data PORT=8000 STATIC_DIR=/app/web
WORKDIR /app
COPY --from=build /src/server/dist/server.mjs ./server.mjs
COPY --from=build /src/web/dist ./web
RUN mkdir -p /data && chown 1000:1000 /data
USER 1000:1000
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
