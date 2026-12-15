# ==============================================================================
# MULTI-STAGE DOCKERFILE — KAMPUNG ADAT SUMBA 3D (THREE.JS + VITE + RAPIER)
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Build TypeScript + Vite Production Bundle
# ------------------------------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public

RUN npm run build

# ------------------------------------------------------------------------------
# Stage 2: Lightweight Nginx Static Runtime
# ------------------------------------------------------------------------------
FROM nginx:1.27-alpine

RUN rm -f /etc/nginx/conf.d/default.conf

COPY nginx/container.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:80/up || exit 1
