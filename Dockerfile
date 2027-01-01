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

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3100
COPY --from=api-builder /app/api/package*.json ./api/
COPY --from=api-builder /app/api/node_modules ./api/node_modules
COPY --from=api-builder /app/api/dist ./api/dist
COPY --from=web-builder /app/web/dist ./web/dist
RUN mkdir -p /app/api/data
WORKDIR /app/api
EXPOSE 3100
CMD ["node", "dist/main.js"]
