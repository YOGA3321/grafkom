#!/bin/bash
# ==============================================================================
# AUTOMATED DOCKER BUILD & PUSH TO DOCKER HUB (yogabd/kampung-sumba-3d)
# Supports versioning: bash build-and-push.sh v1.0.0
# ==============================================================================

set -eo pipefail

export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL="*"

DOCKER_USER="yogabd"
IMAGE_NAME="kampung-sumba-3d"
TAG="${1:-latest}"

echo "🚀 Memulai Build & Push Image Docker ke Docker Hub (${DOCKER_USER}/${IMAGE_NAME}:${TAG})..."

echo "🔐 Memeriksa status login Docker Hub..."
if [ -n "${DOCKER_PASSWORD:-}" ] && [ -n "${DOCKER_USER:-}" ]; then
    echo "$DOCKER_PASSWORD" | docker login -u "$DOCKER_USER" --password-stdin
elif docker info 2>/dev/null | grep -q "Username:"; then
    echo "✅ Sesi Docker Hub aktif terdeteksi."
else
    echo "ℹ️  Menjalankan docker login..."
    docker login
fi

if [ -f .env ]; then
    set -a
    # shellcheck disable=SC1091
    . ./.env
    set +a
fi

echo "📦 Building ${DOCKER_USER}/${IMAGE_NAME}:${TAG}..."
docker build \
    --platform linux/amd64 \
    -t "${DOCKER_USER}/${IMAGE_NAME}:${TAG}" \
    -f Dockerfile \
    .

echo "📤 Pushing ${DOCKER_USER}/${IMAGE_NAME}:${TAG}..."
docker push "${DOCKER_USER}/${IMAGE_NAME}:${TAG}"

if [ "$TAG" != "latest" ]; then
    echo "🏷️  Also tagging & pushing as latest..."
    docker tag "${DOCKER_USER}/${IMAGE_NAME}:${TAG}" "${DOCKER_USER}/${IMAGE_NAME}:latest"
    docker push "${DOCKER_USER}/${IMAGE_NAME}:latest"
fi

echo "🎉 Selesai! Image ${DOCKER_USER}/${IMAGE_NAME}:${TAG} berhasil di-push ke Docker Hub!"
