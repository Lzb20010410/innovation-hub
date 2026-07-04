#!/usr/bin/env bash
# 生产环境部署脚本（Linux 内网/云服务器）
# 用法：bash scripts/deploy.sh
# 幂等：可重复执行，已存在的依赖/进程会自动更新重载
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# 颜色输出
green() { printf "\033[32m%s\033[0m\n" "$*"; }
yellow() { printf "\033[33m%s\033[0m\n" "$*"; }
red()   { printf "\033[31m%s\033[0m\n" "$*"; }

ENV_FILE="$ROOT/server/.env"
if [ ! -f "$ENV_FILE" ]; then
  red "❌ 未找到 server/.env，请先复制模板：cp server/.env.example server/.env 并填写生产值"
  exit 1
fi

# 关键生产配置预检（早失败，避免构建完才发现配置缺失）
check_env() {
  local key="$1" expect="$2" label="$3"
  local val
  val="$(grep -E "^${key}=" "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '[:space:]')"
  if [ -z "$val" ] || [ "$val" = "请替换为随机字符串" ] || [ "$val" = "请设置强密码" ]; then
    red "❌ $label 未配置：请在 server/.env 设置 $key"
    exit 1
  fi
  if [ -n "$expect" ] && [ "$val" != "$expect" ]; then
    red "❌ $label 应为 '$expect'，当前为 '$val'"
    exit 1
  fi
}

NODE_ENV_VAL="$(grep -E '^NODE_ENV=' "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '[:space:]')"
if [ "$NODE_ENV_VAL" != "production" ]; then
  yellow "⚠️  server/.env 中 NODE_ENV 当前为 '${NODE_ENV_VAL:-空}'，生产部署应为 production"
  yellow "    继续执行 10 秒，按 Ctrl+C 中止..."
  sleep 10
fi

check_env JWT_SECRET "" "JWT_SECRET"
check_env ADMIN_INITIAL_PASSWORD "" "ADMIN_INITIAL_PASSWORD"

green "==> 安装依赖（client）..."
cd "$ROOT/client" && npm ci
cd "$ROOT"

green "==> 安装依赖（server）..."
cd "$ROOT/server" && npm ci
cd "$ROOT"

green "==> 构建前端..."
cd "$ROOT/client" && npm run build
cd "$ROOT"

green "==> 构建后端..."
cd "$ROOT/server" && npm run build
cd "$ROOT"

mkdir -p "$ROOT/server/logs" "$ROOT/server/data" "$ROOT/backups"

if command -v pm2 >/dev/null 2>&1; then
  green "==> 启动/重载 PM2..."
  pm2 startOrReload ecosystem.config.cjs --update-env
  pm2 save

  echo ""
  green "✅ 部署完成"
  echo ""
  echo "  健康检查：curl http://127.0.0.1:3001/api/health"
  echo "  日志查看：pm2 logs innovation-hub --lines 100"
  echo "  进程状态：pm2 status"
  echo ""
  yellow "  首次部署如需开机自启，请在服务器上执行："
  echo "    pm2 startup systemd  # 按提示运行最后打印的那条命令"
  echo "    pm2 save"
  echo ""
  yellow "  首次部署如尚未初始化管理员账号："
  echo "    cd server && npm run seed"
  echo "    然后立即用 admin 登录并在「个人中心」修改密码"
else
  echo ""
  yellow "⚠️  未安装 PM2"
  echo "    可手动启动：cd server && NODE_ENV=production node dist/index.js"
  echo "    或安装 PM2：npm install -g pm2 后重跑本脚本"
fi