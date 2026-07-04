# 创新规划建议库

> 汇聚全员智慧，激发创新灵感 —— 员工提交创新计划、展示公司创新规划成果的平台。

## 功能特性

- 账号密码登录（默认关闭公开注册，由管理员创建账号）
- 创新方案展示、投稿、评审、点赞、评论、收藏
- AI 智能分析建议（可接 OpenAI 兼容 API，无配置时使用内置离线建议）
- Excel 导入导出
- 管理后台：用户管理、数据统计、审核、通知

## 技术栈

- **前端**：React + TypeScript + Vite + Ant Design
- **后端**：Node.js + Express + TypeScript
- **数据库**：SQLite（[sql.js](https://github.com/sql-js/sql.js) 纯 WASM，零原生编译依赖）
- **进程守护**：PM2
- **反代 / HTTPS**：Nginx（可选）

---

## 目录结构

```
innovation-hub/
├── client/                 前端（Vite + React）
├── server/                 后端（Express + TS）
│   ├── .env.example        环境变量模板
│   ├── data/               SQLite 数据库文件（运行时生成）
│   └── dist/               构建产物
├── scripts/
│   ├── setup.sh            服务器一键初始化（装 Node/PM2/Nginx）
│   ├── deploy.sh           构建并以 PM2 发布（裸机部署）
│   ├── backup-db.sh        数据库备份（建议加入 crontab）
│   └── restore-db.sh       数据库恢复
├── deploy/
│   └── nginx.conf.example  Nginx 反代示例（含 HTTPS + 80 跳转）
├── Dockerfile              多阶段镜像构建
├── docker-compose.yml      容器化一键部署
├── .github/workflows/ci.yml  CI：构建 + 镜像冒烟
├── ecosystem.config.cjs    PM2 配置（裸机部署用）
└── package.json            根脚本（npm run deploy / build / seed ...）
```

---

## 本地开发

```bash
# 安装依赖
cd server && npm install && cd ../client && npm install && cd ..

# 配置环境（开发用）
cp server/.env.example server/.env
# 开发环境建议: ALLOW_REGISTRATION=true, MIN_PASSWORD_LENGTH=6

# 初始化（仅创建管理员；演示数据用 seed:demo）
cd server && npm run seed:demo && cd ..

# 启动
npm run dev:server   # 端口 3001
npm run dev:client   # 端口 5173（代理 /api -> 3001）
```

---

## 生产部署

### 部署场景速查

| 场景 | HOST | Nginx | HTTPS | 端口暴露 |
|------|------|-------|-------|----------|
| **内网服务器** | `0.0.0.0` | 可选 | 一般不需要 | 直接 `3001` 或经 Nginx `80` |
| **云服务器（公网）** | `127.0.0.1` | **必须** | **必须**（certbot） | 仅 `80` / `443` |

### 场景 A：内网服务器

前端与后端同进程托管，可不经 Nginx 直接对外。

```bash
# 1. 在服务器上一次性初始化基础环境（apt 系/Ubuntu/Debian）
sudo bash scripts/setup.sh

# 2. 上传代码（git clone 或 scp），进入项目根
cp server/.env.example server/.env
# 编辑 server/.env：
#   NODE_ENV=production
#   HOST=0.0.0.0
#   JWT_SECRET=$(openssl rand -base64 48)
#   ADMIN_INITIAL_PASSWORD=<强密码>
#   ALLOW_REGISTRATION=false

# 3. 部署（构建 + PM2 启动）
bash scripts/deploy.sh

# 4. 创建管理员账号（首次）
cd server && npm run seed && cd ..

# 5. PM2 开机自启
pm2 startup systemd   # 按提示把打印的那条 sudo 命令再执行一次
pm2 save

# 6. 访问 http://<服务器IP>:3001，用 admin 登录并立即改密
```

### 场景 B：云服务器（公网 + HTTPS）

后端只监听 `127.0.0.1`，由 Nginx 反代并加 HTTPS。

```bash
# 1. 基础环境（含 Nginx）
sudo bash scripts/setup.sh   # 提示是否装 Nginx 时选 y

# 2. 配置生产 env：HOST=127.0.0.1，CORS_ORIGIN=https://你的域名
cp server/.env.example server/.env
# 编辑关键项（同上，且 HOST=127.0.0.1）

# 3. 构建 + 启动（同上）
bash scripts/deploy.sh
cd server && npm run seed && cd ..

# 4. 配置 Nginx
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/innovation-hub
sudo vi /etc/nginx/sites-available/innovation-hub   # 改 server_name 为你的域名
sudo ln -s /etc/nginx/sites-available/innovation-hub /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# 5. 签发 HTTPS 证书（域名已解析到本机后）
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d innovation.company.com   # 自动续期已由 systemd timer 维护

# 6. PM2 开机自启
pm2 startup systemd && pm2 save

# 7. 访问 https://你的域名，用 admin 登录并立即改密
```

### 场景 C：Docker Compose（云/内网通用，最省心）

无需在宿主机装 Node/PM2，构建与运行全部在容器内完成。适合云服务器或任何装了 Docker 的机器。

```bash
# 1. 配置生产 env（HOST 默认 0.0.0.0，容器内对外；云服务器可保持默认，
#    端口映射改为 127.0.0.1:3001:3001 仅经宿主机 Nginx + HTTPS 反代）
cp server/.env.example server/.env
# 编辑：NODE_ENV=production、JWT_SECRET=<随机48位>、ADMIN_INITIAL_PASSWORD=<强密码>、ALLOW_REGISTRATION=false

# 2. 构建并启动
docker compose up -d --build

# 3. 首次创建管理员（一次性）
docker compose run --rm app node dist/seed.js

# 4. 用 admin 登录并立即改密
docker compose logs -f app          # 查看日志
docker compose restart app         # 重启
docker compose down                # 停止并移除容器（数据保留在 ./server/data）
```

**Docker 部署要点：**
- 数据库持久化：宿主机 `./server/data` 挂载到容器，备份/恢复脚本 `scripts/backup-db.sh` / `restore-db.sh` 在宿主机上**照常使用**（直接操作 `./server/data/innovation.db`）。
- 日志：宿主机 `./logs` 挂载到容器，同时容器 stdout 也由 Docker 日志驱动管理（`docker compose logs`）。
- 进程守护：由 compose 的 `restart: unless-stopped` 接管，**无需 PM2**。
- HTTPS：云服务器在宿主机跑 Nginx + certbot 反代到 `127.0.0.1:3001`（把 compose 的 `ports` 改为 `127.0.0.1:3001:3001`），Nginx 配置仍用 `deploy/nginx.conf.example`。
- 内网：保持 `ports: "3001:3001"`，直接 `http://<服务器IP>:3001` 访问。

### 更新已部署的版本

```bash
# 裸机（PM2）：拉取新代码后重新构建并零停机重载
git pull && bash scripts/deploy.sh
# deploy.sh 内执行 pm2 startOrReload --update-env，会平滑重载

# Docker：重新构建镜像并替换容器（数据保留）
git pull && docker compose up -d --build
```

---

## 环境变量说明

| 变量 | 说明 | 生产建议 |
|------|------|----------|
| `NODE_ENV` | 运行环境 | `production` |
| `PORT` | 服务端口 | `3001` |
| `HOST` | 监听地址 | 内网 `0.0.0.0` / 云服务器 `127.0.0.1` |
| `JWT_SECRET` | JWT 签名密钥 | ≥ 32 位随机串（`NODE_ENV=production` 时强制校验） |
| `ALLOW_REGISTRATION` | 是否开放注册 | `false` |
| `CORS_ORIGIN` | 跨域来源（逗号分隔） | 同机留空；前后端分离填前端域名 |
| `BODY_LIMIT` | 请求体大小上限 | `10mb`（如 Excel/封面更大可上调，nginx 的 `client_max_body_size` 同步上调） |
| `ADMIN_INITIAL_PASSWORD` | 首次 seed 的管理员密码 | 强密码 ≥ 8 位（生产强制校验） |
| `SEED_DEMO_DATA` | seed 时写演示数据 | `false` |
| `MIN_PASSWORD_LENGTH` | 密码最小长度 | `8` |
| `OPENAI_API_KEY` | AI 接口密钥（可选） | 留空则用内置离线建议 |
| `OPENAI_BASE_URL` | OpenAI 兼容 API 地址 | `https://api.openai.com/v1` |

> 生产模式下未配置 `JWT_SECRET` 或 `ADMIN_INITIAL_PASSWORD`（或仍为默认弱值）时进程会**直接退出**，避免误用弱配置上线。

---

## 用户管理

公开注册关闭时，管理员在 **管理后台 → 用户管理 → 创建用户** 为员工开通账号。
管理员可设置用户角色：普通用户 / 评审员 / 管理员。

---

## AI 功能

- 未配置 `OPENAI_API_KEY` 时使用内置离线建议（按规则模板生成，零外呼）
- 配置后接入 OpenAI 兼容 API（OpenAI、Azure OpenAI、各类网关均可），模型默认 `gpt-3.5-turbo`

---

## 数据备份与恢复

```bash
# 手动备份（cp 数据库文件到 backups/，保留最近 30 份）
npm run backup:db

# crontab 每日 2 点自动备份
crontab -e
# 加入：
0 2 * * * /path/to/innovation-hub/scripts/backup-db.sh

# 从备份恢复（覆盖当前数据库，会先把当前库另存为 pre-restore_<时间>.db）
npm run restore:db -- backups/innovation_20260101_020000.db
npm run restore:db -- latest        # 恢复最近一次备份
```

> 恢复前建议先 `pm2 stop innovation-hub` 停服，恢复后 `pm2 restart innovation-hub`。

---

## 运维常用命令

```bash
pm2 status                          # 进程状态
pm2 logs innovation-hub --lines 100 # 实时日志
pm2 restart innovation-hub          # 重启
pm2 reload innovation-hub           # 零停机重载
pm2 stop innovation-hub             # 停止
curl http://127.0.0.1:3001/api/health   # 健康检查
```

---

## 关于数据库（sql.js）的重要说明 ⚠️

本项目使用 **sql.js**（SQLite 编译为 WASM）作为数据库：

- **优势**：零原生编译依赖，云服务器和内网部署都无需安装编译工具链，跨平台一致。
- **约束**：
  1. **必须单实例**：`ecosystem.config.cjs` 中 `instances: 1`，**切勿改成多实例** —— 多进程同时写同一 .db 文件会损坏数据。
  2. **整体加载 + 整体写盘**：每次写入会把整个数据库文件覆写回磁盘；数据量增大后内存占用与写入耗时随之上升。
  3. **崩溃风险**：写盘过程中进程被 kill/掉电，可能损坏 .db 文件 —— 因此**务必开启每日备份**（见上节）。
- **容量建议**：几千条创新规划、几十到几百用户场景下表现良好；如预期数据量更大或写入频繁，建议后续迁移到 `better-sqlite3`（原生绑定，事务写盘，安全且快）或外部数据库（PostgreSQL/MySQL），届时需移除 `saveDb()` 调用并改用驱动的事务 API。

---

## 首次上线安全清单

- [ ] `server/.env` 中 `NODE_ENV=production`
- [ ] `JWT_SECRET` 为新生成的 ≥32 位随机串（非默认值）
- [ ] `ADMIN_INITIAL_PASSWORD`为强密码，且首次登录后已修改
- [ ] `ALLOW_REGISTRATION=false`（除非确需公开注册）
- [ ] 已配置 PM2 开机自启（`pm2 startup` + `pm2 save`）
- [ ] 已配置每日数据库备份（crontab）
- [ ] 公网部署：已配置 Nginx + HTTPS（certbot），仅暴露 80/443，`HOST=127.0.0.1`
- [ ] 已用 admin 账号走通登录 → 投稿 → 审核 → 点赞/评论 → 导出 主流程

---

## 构建产物说明

- `npm run build` 编译前端到 `client/dist/`、后端到 `server/dist/`（已在 `.gitignore` 中忽略）
- 生产启动入口：`server/dist/index.js`，同时托管 `client/dist/` 静态资源
- 若启动时未找到 `client/dist/`，生产模式会打印警告（API 仍可用，但前端不可访问）