# One container: the React web app and the Node.js API together (recommended for Northflank).
# Build from the repository root:  docker build -t askmedi .
FROM node:22-alpine AS web
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund
COPY frontend/ .
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production HOSTED=true APP_ENV=production PORT=8000 WEB_DIR=/app/web LOAD_SAMPLE_DATA=false
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund
COPY backend/ .
COPY --from=web /app/dist /app/web
RUN addgroup -S app && adduser -S app -G app && chown -R app:app /app
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD wget -qO- "http://127.0.0.1:${PORT}/api/v1/health" >/dev/null || exit 1
# Database tables are created / upgraded automatically on start (src/migrate.js).
CMD ["node", "src/server.js"]
