# syntax=docker/dockerfile:1
#
# Base image pinned by multi-arch index digest [A03-4].
# Same node:24-alpine index digest as StreamScout (refresh with scripts/pin-base-image.sh).
ARG NODE_IMAGE=node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5

FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY vite.config.ts ./
COPY server ./server
COPY web ./web
# ONNX Runtime (WebAssembly) for the background cut-out: only the Node.js entry and its one WebAssembly build
# are used; the browser bundles, sources and other builds (about 130 MB) are left out
RUN npm run build \
 && npm prune --omit=dev --ignore-scripts \
 && cd node_modules/onnxruntime-web \
 && rm -rf lib docs \
 && find dist -type f ! -name 'ort.node.min.mjs' ! -name 'ort-wasm-simd-threaded.mjs' ! -name 'ort-wasm-simd-threaded.wasm' -delete

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    NODE_OPTIONS="--disable-warning=ExperimentalWarning"
WORKDIR /app
# Only what's needed to run: compiled server, built web app, production deps.
COPY --from=build --chown=root:root /src/package.json ./package.json
COPY --from=build --chown=root:root /src/node_modules ./node_modules
COPY --from=build --chown=root:root /src/server/dist ./server/dist
COPY --from=build --chown=root:root /src/web/dist ./web/dist
# The background-removal model (U²-Net-p, Apache-2.0), checked against its SHA-256 before it is loaded [A08-1]
COPY --chown=root:root models/u2netp.onnx ./models/u2netp.onnx
# npm and corepack are not needed at runtime; removing them shrinks the attack surface.
# Pending Alpine security fixes first: the base image can lag behind them (the image scan blocks on fixable High/Critical).
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
 && mkdir -p /data && chown 1000:1000 /data && chmod 0700 /data
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server/dist/index.js"]
