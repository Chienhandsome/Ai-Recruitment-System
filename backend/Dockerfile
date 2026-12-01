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
# VNPT SmartCA: signed-PDF verification runs scripts/verify-smartca-pdf.py (pyHanko)
# with SMARTCA_PYTHON=/opt/smartca-venv/bin/python. Build tools are removed after pip.
COPY scripts/requirements-smartca.txt /tmp/requirements-smartca.txt
RUN apk add --no-cache python3 tzdata \
 && apk add --no-cache --virtual .smartca-build gcc musl-dev libffi-dev python3-dev \
 && python3 -m venv /opt/smartca-venv \
 && /opt/smartca-venv/bin/pip install --no-cache-dir -r /tmp/requirements-smartca.txt \
 && /opt/smartca-venv/bin/python -c "import pyhanko, pyhanko_certvalidator" \
 && apk del .smartca-build \
 && rm /tmp/requirements-smartca.txt
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
# Fonts for contract PDFs (resolved from process.cwd()/assets/fonts).
COPY --from=build /app/assets ./assets
COPY package.json ./
COPY scripts/bootstrap-empty-db.js ./scripts/bootstrap-empty-db.js
# SmartCaPdfVerifier resolves this from process.cwd() (/app).
COPY scripts/verify-smartca-pdf.py ./scripts/verify-smartca-pdf.py
# Local contract templates/evidence are written under process.cwd()/uploads.
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO /dev/null http://127.0.0.1:3001/api || exit 1
# Empty database: build schema from schema.prisma first (see the script).
CMD ["sh", "-c", "node scripts/bootstrap-empty-db.js && npm run start:prod"]
