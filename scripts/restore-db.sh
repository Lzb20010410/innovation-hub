#!/usr/bin/env bash
# 数据库恢复脚本：从 backups/ 中恢复指定备份文件
# 用法：
#   bash scripts/restore-db.sh backups/innovation_20260101_020000.db
#   bash scripts/restore-db.sh latest         # 恢复最近一次备份
#
# ⚠️  恢复会覆盖当前数据库，建议先停掉服务（pm2 stop innovation-hub）再恢复
set -euo pipefail

green() { printf "\033[32m%s\033[0m\n" "$*"; }
yellow() { printf "\033[33m%s\033[0m\n" "$*"; }
red() { printf "\033[31m%s\033[0m\n" "$*"; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="$ROOT/server/data/innovation.db"
BACKUP_DIR="$ROOT/backups"

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  red "❌ 用法：bash scripts/restore-db.sh <备份文件路径|latest>"
  exit 1
fi

if [ "$TARGET" = "latest" ]; then
  TARGET="$(ls -1t "$BACKUP_DIR"/innovation_*.db 2>/dev/null | head -n1 || true)"
  if [ -z "$TARGET" ]; then
    red "❌ 未在 $BACKUP_DIR 找到任何备份"
    exit 1
  fi
  yellow "==> 使用最近一次备份：$TARGET"
fi

if [ ! -f "$TARGET" ]; then
  red "❌ 备份文件不存在：$TARGET"
  exit 1
fi

if [ -f "$DB" ]; then
  STAMP="$(date +%Y%m%d_%H%M%S)"
  SAFE="$BACKUP_DIR/pre-restore_${STAMP}.db"
  cp "$DB" "$SAFE"
  yellow "==> 当前数据库已先备份到：$SAFE"
fi

mkdir -p "$ROOT/server/data"
cp "$TARGET" "$DB"
green "✅ 已从 $TARGET 恢复到 $DB"
echo ""
yellow "  如需重启服务：pm2 restart innovation-hub"