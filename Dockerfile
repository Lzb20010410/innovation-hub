# ============================================================================
# 创新规划建议库 - 多阶段 Dockerfile
# 构建前端 + 后端，运行时仅保留产物与生产依赖；SQLite 用随包预编译二进制，无需 node-gyp 编译
# 用法：docker build -t innovation-hub .
#       docker compose up -d（见 docker-compose.yml）
# ============================================================================

# ---------- 构建阶段 ----------
FROM node:20-bookworm-slim AS build
WORKDIR /app

# 先复制 lockfile，利用层缓存（依赖不变时跳过 npm ci）
COPY client/package.json client/package-lock.json client/
COPY server/package.json server/package-lock.json server/

# 安装全部依赖（含 dev，构建所需）
RUN cd client && npm ci && cd ../server && npm ci

# 复制源码并构建
COPY client/ client/
COPY server/ server/
RUN cd client && npm run build && cd ../server && npm run build

# 构建产物已生成；将 server 依赖裁剪为生产依赖，供运行阶段复制
RUN cd server && npm ci --omit=dev --ignore-scripts

# ---------- 运行阶段 ----------
FROM node:20-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3001 \
    HOST=0.0.0.0

# 仅复制运行所需：后端产物 + 生产依赖 + 前端静态资源
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/node_modules server/node_modules
COPY --from=build /app/server/package.json server/package.json
COPY --from=build /app/client/dist client/dist

# 数据库与日志目录（由 volume 挂载持久化）
RUN mkdir -p server/data server/logs

EXPOSE 3001

# cwd 设为 server，便于 dotenv 与相对路径与本地一致
WORKDIR /app/server

# 进程级守护交给 Docker 的 --restart / compose 的 restart 策略
# （容器内不再额外跑 PM2，遵循 "一个容器一个进程"）
CMD ["node", "dist/index.js"]