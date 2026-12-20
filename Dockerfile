# ===== BUILD STAGE =====
# Build platform: linux/amd64 (required by Render)
FROM --platform=linux/amd64 node:20-alpine AS builder

WORKDIR /app

# ── Layer 1: Install system deps ───────────────────────────
# OpenSSL is required by Prisma on Alpine
RUN apk add --no-cache openssl

# ── Layer 2: Install Node dependencies ─────────────────────
# Copy only package files first for Docker layer caching.
# This layer only rebuilds when package.json / lockfile changes.
COPY package.json package-lock.json tsconfig.json ./
COPY backend/package.json backend/tsconfig.json backend/
COPY frontend/package.json frontend/tsconfig.json frontend/
COPY frontend/next.config.mjs frontend/
COPY shared/package.json shared/tsconfig.json shared/

# Disable npm update notifier (noise during build)
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

# Install ALL dependencies (including devDeps needed for tsc build).
# --ignore-scripts skips postinstall hook (prisma generate needs schema file)
RUN npm ci --ignore-scripts

# ── Layer 3: Build shared package ──────────────────────────
COPY shared/*.ts shared/
COPY shared/contracts/ shared/contracts/

RUN npm run build:shared

# ── Layer 4: Generate Prisma client ────────────────────────
# Copy prisma schema BEFORE backend source so that schema changes
# are the only thing that invalidates this cache layer.
COPY backend/prisma backend/prisma

RUN npx prisma generate --schema backend/prisma/schema.prisma

# ── Layer 5: Build backend (Express) ───────────────────────
# Source changes invalidate this layer, but not the prisma layer above.
COPY backend/src backend/src

ENV NODE_ENV=production
RUN npm run build:backend

# ── Layer 6: Build frontend (Next.js) ──────────────────────
COPY frontend/src frontend/src
COPY frontend/public frontend/public

ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_SOCKET_URL
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
ENV NEXT_PUBLIC_SOCKET_URL=${NEXT_PUBLIC_SOCKET_URL}
ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID=${NEXT_PUBLIC_GOOGLE_CLIENT_ID}
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build --workspace=frontend

# ── Layer 7: Prune devDependencies for smaller final image ──
# Reduce node_modules size in the builder before copying to runner.
# This avoids running prune in the runner stage where it's slower.
RUN npm prune --omit=dev

# ===== FRONTEND PRODUCTION STAGE =====
FROM --platform=linux/amd64 node:20-alpine AS frontend-runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
# Force 0.0.0.0: the standalone server binds to process.env.HOSTNAME || '0.0.0.0',
# and Render/Docker set HOSTNAME to the instance hostname (unroutable → 502).
ENV HOSTNAME=0.0.0.0

# Copy standalone output (self-contained Next.js server).
# En monorepo, el standalone genera una subcarpeta frontend/ (standalone/frontend/server.js)
# porque el workspace vive en frontend/ dentro del tracing root.
COPY --from=builder --chown=node:node /app/frontend/.next/standalone ./

# Copy static files (not included in standalone by default)
COPY --from=builder --chown=node:node /app/frontend/.next/static ./frontend/.next/static

# Copy public assets
COPY --from=builder --chown=node:node /app/frontend/public ./frontend/public

USER node

EXPOSE 3000

# Start Next.js standalone server
CMD ["node", "frontend/server.js"]

# ===== PRODUCTION STAGE (Next.js foreground + Express background) =====
# Architecture:
#   - Next.js standalone runs on Render's $PORT (foreground, handles HTTP)
#   - Express backend runs on internal port 4001 (background)
#   - Next.js rewrites /api/* -> Express via next.config.mjs
FROM --platform=linux/amd64 node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

# Install openssl (required by Prisma on Alpine) + curl (for healthchecks)
RUN apk add --no-cache openssl curl

# ── Copy production dependencies (already pruned in builder) ──
COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./
COPY --from=builder /app/backend/package.json ./backend/
COPY --from=builder /app/shared/package.json ./shared/

# node_modules is already pruned in builder stage (Layer 7)
# No need to run npm prune again here
COPY --from=builder /app/node_modules ./node_modules

# ── Backend (Express) ────────────────────────────────
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/backend/prisma ./backend/prisma
COPY --from=builder /app/shared/dist ./shared/dist

# ── Frontend (Next.js standalone) ─────────────────────
# En monorepo el standalone genera subcarpeta frontend/ (standalone/frontend/server.js).
# Copiamos el CONTENIDO de standalone/frontend a /app/frontend para que
# server.js quede en /app/frontend/server.js (como espera start.sh) y los
# assets static/public queden junto a él.
COPY --from=builder /app/frontend/.next/standalone/frontend ./frontend

# Static files are not included in standalone by default
COPY --from=builder /app/frontend/.next/static ./frontend/.next/static

# Public assets (favicon, robots.txt, etc.)
COPY --from=builder /app/frontend/public ./frontend/public

# Frontend listens on Render's $PORT, backend on internal 4001
EXPOSE 4000

# Copy startup script
COPY --chown=node:node start.sh /start.sh
RUN chmod +x /start.sh && mkdir -p /app/backend/uploads && chown -R node:node /app /start.sh

USER node

CMD ["/start.sh"]
