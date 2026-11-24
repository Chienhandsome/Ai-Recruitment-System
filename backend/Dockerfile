# core-service (the former monolith). Build context: backend/
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run build:prod && npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
# Fonts for contract PDFs (resolved from process.cwd()/assets/fonts).
COPY --from=build /app/assets ./assets
COPY package.json ./
COPY scripts/bootstrap-empty-db.js ./scripts/bootstrap-empty-db.js
# Local contract templates/evidence are written under process.cwd()/uploads.
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO /dev/null http://127.0.0.1:3001/api || exit 1
# Empty database: build schema from schema.prisma first (see the script).
CMD ["sh", "-c", "node scripts/bootstrap-empty-db.js && npm run start:prod"]
