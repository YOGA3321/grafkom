#!/bin/bash
# ==============================================================================
# ZERO-DOWNTIME ROLLING DEPLOYMENT SCRIPT — KAMPUNG ADAT SUMBA 3D
# Usage:
#   bash deploy-rolling.sh          # Pull dari Docker Hub/GHCR & rolling update
#   bash deploy-rolling.sh --local  # Build langsung di server & rolling update
# ==============================================================================

set -euo pipefail

MODE="${1:-pull}"
DOCKER_USER="yogabd"
GHCR_OWNER="yoga3321"
IMAGE_NAME="kampung-sumba-3d"
APP1_PORT="${APP1_PORT:-8201}"
APP2_PORT="${APP2_PORT:-8202}"

if [ "$MODE" = "--local" ]; then
    echo "🔨 [1/4] Build image lokal (${DOCKER_USER}/${IMAGE_NAME}:latest)..."
    DOCKER_BUILDKIT=1 docker compose build
else
    echo "📥 [1/4] Menarik (Pull) image Docker terbaru..."
    PULL_SUCCESS=false

    if curl -s -m 4 https://registry-1.docker.io/v2/ > /dev/null 2>&1; then
        echo "🌐 Jalur Docker Hub aktif. Menarik image dari Docker Hub..."
        if docker compose pull; then
            PULL_SUCCESS=true
            echo "✅ [DOCKER HUB] Berhasil menarik image terbaru."
        fi
    else
        echo "⚠️  Koneksi ke Docker Hub timeout / tidak tersedia."
    fi

    if [ "$PULL_SUCCESS" = false ]; then
        echo "⚡ [FALLBACK AKTIF] Menarik image dari GitHub Container Registry (ghcr.io)..."
        docker pull "ghcr.io/${GHCR_OWNER}/${IMAGE_NAME}:latest"
        docker tag "ghcr.io/${GHCR_OWNER}/${IMAGE_NAME}:latest" "${DOCKER_USER}/${IMAGE_NAME}:latest"
        echo "✅ [GHCR SUKSES] Image berhasil disinkronkan."
    fi
fi

# 2. Rolling update App1 (App2 tetap melayani 100% trafik user)
echo "🔄 [2/4] Mengupdate App1 (Port ${APP1_PORT})... App2 tetap melayani trafik user."
docker compose up -d --no-deps --force-recreate app1

echo "⏳ Menunggu App1 sehat..."
APP1_HEALTHY=false
for i in $(seq 1 15); do
    if curl -s -f "http://127.0.0.1:${APP1_PORT}/up" > /dev/null 2>&1; then
        echo "✅ App1 SEHAT dan aktif melayani trafik!"
        APP1_HEALTHY=true
        break
    fi
    echo "   Menunggu App1... ($i/15)"
    sleep 1
done

if [ "$APP1_HEALTHY" = false ]; then
    echo "❌ FATAL: App1 gagal lolos healthcheck! Deployment dibatalkan."
    exit 1
fi

# 3. Rolling update App2 (App1 yang baru sudah aktif melayani trafik user)
echo "🔄 [3/4] Mengupdate App2 (Port ${APP2_PORT})... App1 melayani trafik user."
docker compose up -d --no-deps --force-recreate app2

echo "⏳ Menunggu App2 sehat..."
APP2_HEALTHY=false
for i in $(seq 1 15); do
    if curl -s -f "http://127.0.0.1:${APP2_PORT}/up" > /dev/null 2>&1; then
        echo "✅ App2 SEHAT dan aktif melayani trafik!"
        APP2_HEALTHY=true
        break
    fi
    echo "   Menunggu App2... ($i/15)"
    sleep 1
done

if [ "$APP2_HEALTHY" = false ]; then
    echo "❌ FATAL: App2 gagal lolos healthcheck!"
    exit 1
fi

# 4. Bersihkan image usang
echo "🧹 [4/4] Membersihkan image usang..."
docker image prune -a -f

echo "🎉 DEPLOYMENT SELESAI TANPA DOWNTIME (0ms Downtime, No 502)!"
