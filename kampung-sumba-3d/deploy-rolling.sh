#!/bin/bash
# ==============================================================================
# ZERO-DOWNTIME ROLLING DEPLOYMENT SCRIPT — KAMPUNG ADAT SUMBA 3D (app1 & app2)
# Usage: ./deploy-rolling.sh
# ==============================================================================

set -euo pipefail

DOCKER_USER="yogabd"
GHCR_OWNER="yoga3321"
IMAGE_NAME="kampung-sumba-3d"
APP1_PORT="${APP1_PORT:-8201}"
APP2_PORT="${APP2_PORT:-8202}"

echo "🚀 Memulai Zero-Downtime Rolling Deployment untuk Kampung Sumba 3D (app1 & app2)..."

echo "📥 [1/4] Menarik (Pull) image Docker terbaru dari Docker Hub..."
PULL_SUCCESS=false

if curl -s -m 4 https://registry-1.docker.io/v2/ > /dev/null 2>&1; then
    if docker compose pull; then
        PULL_SUCCESS=true
        echo "✅ [DOCKER HUB] Image ${DOCKER_USER}/${IMAGE_NAME}:latest berhasil ditarik."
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

echo "🔄 [2/4] Mengupdate sumba-3d-app1 (Port ${APP1_PORT})..."
docker compose up -d --no-deps --force-recreate app1

echo "⏳ Menunggu sumba-3d-app1 healthy (/up)..."
APP1_HEALTHY=false
for i in $(seq 1 15); do
    if curl -s -f "http://127.0.0.1:${APP1_PORT}/up" > /dev/null 2>&1; then
        echo "✅ sumba-3d-app1 SEHAT dan siap melayani trafik!"
        APP1_HEALTHY=true
        break
    fi
    sleep 1
done

if [ "$APP1_HEALTHY" = false ]; then
    echo "❌ FATAL: sumba-3d-app1 gagal lolos healthcheck!"
    exit 1
fi

echo "🔄 [3/4] Mengupdate sumba-3d-app2 (Port ${APP2_PORT})..."
docker compose up -d --no-deps --force-recreate app2

echo "⏳ Menunggu sumba-3d-app2 healthy (/up)..."
APP2_HEALTHY=false
for i in $(seq 1 15); do
    if curl -s -f "http://127.0.0.1:${APP2_PORT}/up" > /dev/null 2>&1; then
        echo "✅ sumba-3d-app2 SEHAT dan aktif!"
        APP2_HEALTHY=true
        break
    fi
    sleep 1
done

if [ "$APP2_HEALTHY" = false ]; then
    echo "❌ FATAL: sumba-3d-app2 gagal lolos healthcheck!"
    exit 1
fi

echo "🧹 [4/4] Membersihkan image Docker usang..."
docker image prune -a -f

echo "🎉 DEPLOYMENT SELESAI TANPA DOWNTIME! Kedua instance (${APP1_PORT} & ${APP2_PORT}) aktif."
