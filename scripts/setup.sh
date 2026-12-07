#!/usr/bin/env bash
# 服务器一键初始化（Ubuntu / Debian）
# 用法：在目标服务器上 sudo bash scripts/setup.sh
# 做的事：
#   1. 安装 Node.js 22 LTS（NodeSource）
#   2. 安装 PM2（全局，用于进程守护与开机自启）
#   3. 可选：安装并启用 Nginx（用于反向代理 / HTTPS）
#   4. 打印后续步骤提示
set -euo pipefail

green() { printf "\033[32m%s\033[0m\n" "$*"; }
yellow() { printf "\033[33m%s\033[0m\n" "$*"; }
red()   { printf "\033[31m%s\033[0m\n" "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  red "❌ 请使用 sudo 运行：sudo bash scripts/setup.sh"
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  red "❌ 本脚本仅支持 apt 系发行版（Ubuntu / Debian）。请手动安装 Node.js 22 与 PM2。"
  exit 1
fi

green "==> 更新 apt 索引..."
apt-get update -y

green "==> 安装基础工具..."
apt-get install -y curl ca-certificates gnupg

# --- Node.js 22 LTS（better-sqlite3 预编译二进制按 N-API 10 构建，Node 20 只有 9）---
node_major() { node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/'; }
if command -v node >/dev/null 2>&1 && [ "$(node_major)" -ge 22 ]; then
  green "==> Node.js 已满足要求（22+）：$(node -v)"
else
  if command -v node >/dev/null 2>&1; then
    yellow "⚠️  当前 Node.js 版本为 $(node -v)，低于数据库原生模块要求的 22，本脚本将安装 Node 22 LTS（NodeSource）"
  fi
  green "==> 通过 NodeSource 安装 Node.js 22 LTS..."
  if [ ! -f /etc/apt/keyrings/nodesource.gpg ]; then
    mkdir -p /etc/apt/keyrings
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
  fi
  # 每次都重写源，避免旧机器上残留的 node_20.x 源让升级静默失效
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -y
  apt-get install -y nodejs
  green "    已安装：$(node -v)，npm $(npm -v)"
fi

# --- PM2 ---
if command -v pm2 >/dev/null 2>&1; then
  green "==> PM2 已安装：$(pm2 -v | head -n1)"
else
  green "==> 安装 PM2..."
  npm install -g pm2
fi

# --- Nginx（可选）---
green ""
yellow "==> 是否安装 Nginx？（反向代理 / HTTPS 用，推荐：y）"
read -r -p "    [y/N] " install_nginx
install_nginx="${install_nginx:-N}"
if [[ "$install_nginx" =~ ^[Yy]$ ]]; then
  apt-get install -y nginx
  systemctl enable --now nginx
  green "    Nginx 已安装并启动"
else
  yellow "    跳过 Nginx 安装。"
fi

green ""
green "✅ 基础环境就绪"
echo ""
echo "  下一步："
echo "    1) 将项目代码上传到服务器（git clone 或 scp）"
echo "    2) cd <项目根> && cp server/.env.example server/.env，编辑为生产值"
echo "       - NODE_ENV=production"
echo "       - JWT_SECRET=\$(openssl rand -base64 48)"
echo "       - ADMIN_INITIAL_PASSWORD=<强密码>"
echo "       - 推荐云服务器：HOST=127.0.0.1，经 Nginx 反代；内网：HOST=0.0.0.0"
echo "    3) bash scripts/deploy.sh"
echo "    4) cd server && npm run seed  # 创建管理员账号"
echo "    5) 用 admin 登录并立即改密"
echo ""
yellow "  PM2 开机自启："
echo "    pm2 startup systemd  # 按提示把打印的命令再用 sudo 执行一次"
echo "    pm2 save"
echo ""
if [[ "$install_nginx" =~ ^[Yy]$ ]]; then
  yellow "  Nginx 配置："
  echo "    sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/innovation-hub"
  echo "    按域名/端口编辑后：sudo ln -s .../sites-available/innovation-hub /etc/nginx/sites-enabled/"
  echo "    sudo nginx -t && sudo systemctl reload nginx"
  echo ""
  echo "    HTTPS（云服务器，域名已解析后）："
  echo "      sudo apt-get install -y certbot python3-certbot-nginx"
  echo "      sudo certbot --nginx -d innovation.company.com"
fi