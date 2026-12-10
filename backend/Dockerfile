# syntax=docker/dockerfile:1
#
# Production image of the API. Build from the repo root (the API imports
# ../shared):
#   docker build -f backend/Dockerfile -t sklad-api .
# Run migrations before starting a new version (see docs/deploy.md):
#   docker run --rm --env-file api.env sklad-api npx prisma migrate deploy

ARG NODE_IMAGE=node:24-alpine

# ── 1. Install all dependencies and build ─────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY shared /app/shared
COPY backend ./
# prisma.config.ts requires DATABASE_URL even for `generate`, which never
# connects: a placeholder keeps real credentials out of the build.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build npx prisma generate \
 && npm run build \
 && npm prune --omit=dev --no-audit --no-fund

# ── 2. Runtime: compiled code and production dependencies only ────────
FROM ${NODE_IMAGE} AS runtime
# OpenSSL for Prisma's migration engine (prisma migrate deploy).
RUN apk add --no-cache openssl
ENV NODE_ENV=production \
    PORT=3001
WORKDIR /app/backend

COPY --from=build --chown=node:node /app/backend/package.json ./
COPY --from=build --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=build --chown=node:node /app/backend/dist ./dist
# Migrations and the Prisma CLI config, for `npx prisma migrate deploy`.
COPY --from=build --chown=node:node /app/backend/prisma ./prisma
COPY --from=build --chown=node:node /app/backend/prisma.config.ts ./

USER node
EXPOSE 3001

# /api/health answers 503 when the database is unreachable.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# node directly (not npm), so SIGTERM reaches the app and its shutdown hooks run.
CMD ["node", "dist/backend/src/main.js"]
