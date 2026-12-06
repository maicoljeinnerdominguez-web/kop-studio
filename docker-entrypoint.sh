#!/bin/sh
# KOP STUDIO - Production Entrypoint
set -e

# CRITICAL: Force Next.js to bind to 0.0.0.0 (all interfaces)
# Docker sets HOSTNAME to container ID which breaks binding
export HOSTNAME="0.0.0.0"

# Database URL: prefer DATABASE_URL (Railway's default Postgres reference),
# then POSTGRES_URL, then build it from individual POSTGRES_* vars.
case "$DATABASE_URL" in
  postgres://*|postgresql://*) ;;
  *) export DATABASE_URL="${POSTGRES_URL:-postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${POSTGRES_HOST}:${POSTGRES_PORT:-5432}/${POSTGRES_DATABASE}}" ;;
esac

# Sync Prisma schema to database.
# Additive changes (new tables/columns) are applied automatically. Changes that
# would DELETE data (dropping a column or table) are refused instead of being
# applied silently: the deploy keeps running and the log says what to review.
prisma db push --skip-generate 2>&1 || echo "[entrypoint] prisma db push did not apply changes; review the log above (destructive schema changes are never applied automatically)"

# Start Next.js
exec node server.js