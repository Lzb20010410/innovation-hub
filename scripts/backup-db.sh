#!/usr/bin/env bash
# 数据库备份脚本，建议加入 crontab 每日执行
# crontab 示例：0 2 * * * /path/to/innovation-hub/scripts/backup-db.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="$ROOT/server/data/innovation.db"
BACKUP_DIR="$ROOT/backups"
STAMP="$(date +%Y%m%d_%H%M%S)"
LOCK="$BACKUP_DIR/.backup.lock"

if [ ! -f "$DB" ]; then
  echo "数据库文件不存在: $DB" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

# 简单文件锁，避免定时任务并发重入
exec 9>"$LOCK"
if ! flock -n 9; then
  echo "已有备份进程在运行，跳过" >&2
  exit 0
fi

cp "$DB" "$BACKUP_DIR/innovation_${STAMP}.db"

# 保留最近 30 份
ls -1t "$BACKUP_DIR"/innovation_*.db 2>/dev/null | grep -v 'pre-restore_' | tail -n +31 | xargs -r rm -f

echo "✅ 已备份到 $BACKUP_DIR/innovation_${STAMP}.db"