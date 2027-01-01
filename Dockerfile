FROM node:24-slim AS web-builder
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:24-slim AS api-builder
WORKDIR /app/api
COPY api/package*.json ./
RUN npm ci
COPY api/ ./
RUN npm run build
# Nur die CPU-Bibliothek für dieses System behalten
RUN cd node_modules/onnxruntime-node/bin/napi-v6 && rm -rf darwin win32 && rm -f linux/*/libonnxruntime_providers_*
# Suchmodell fest ins Image legen, damit der Betrieb ohne Internet auskommt
RUN MODEL_DIR=/app/models node -e "new (require('./dist/memory/embedding.service.js').EmbeddingService)().embedQuery('Test').then(v => { if (v.length !== 768) process.exit(1) })"
RUN npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3100
ENV MODEL_DIR=/app/models
COPY --from=api-builder /app/models ./models
COPY --from=api-builder /app/api/package*.json ./api/
COPY --from=api-builder /app/api/node_modules ./api/node_modules
COPY --from=api-builder /app/api/dist ./api/dist
COPY --from=web-builder /app/web/dist ./web/dist
RUN mkdir -p /app/api/data
WORKDIR /app/api
EXPOSE 3100
HEALTHCHECK --interval=5s --timeout=4s --start-period=90s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/v1/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]
