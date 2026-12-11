# syntax=docker/dockerfile:1
#
# Production image of the web app. Build from the repo root (the app imports
# ../shared). The API address is inlined into the browser bundle and the CSP
# at build time, so each environment needs its own image:
#   docker build -f frontend/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.uz/api -t sklad-web .

ARG NODE_IMAGE=node:24-alpine

# ── 1. Install dependencies and build the standalone server ───────────
FROM ${NODE_IMAGE} AS build
WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY shared /app/shared
COPY frontend ./

ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
# next.config.ts refuses a production build without NEXT_PUBLIC_API_URL.
RUN npm run build

# ── 2. Runtime: the traced server, static assets, nothing else ────────
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app

# Traced from the repo root: the server lives at frontend/server.js.
COPY --from=build --chown=node:node /app/frontend/.next/standalone ./
COPY --from=build --chown=node:node /app/frontend/.next/static ./frontend/.next/static

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "frontend/server.js"]
