# The whole system in one image: the API, and the web app it serves.
# Used by docker-compose.prod.yml (see docs/deployment.md).

FROM node:22-slim AS web
WORKDIR /app/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web ./
RUN npm run build

FROM node:22-slim AS api
WORKDIR /app/apps/api
COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-slim
ENV NODE_ENV=production PORT=4000
WORKDIR /app/apps/api
COPY --from=api /app/apps/api/node_modules ./node_modules
COPY apps/api/package.json ./
COPY apps/api/src ./src
COPY --from=web /app/apps/web/dist /app/apps/web/dist
USER node
EXPOSE 4000
# Healthy = running and the database answers.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/ready`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# New migrations are applied before the new version starts.
CMD ["sh", "-c", "node src/db/migrate.js && exec node src/server.js"]
