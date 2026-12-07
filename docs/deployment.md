# 本机与服务器试用部署说明

## 适用范围

当前版本可用于**非敏感数据、少量可信参与者、单实例的受控试用**。权限、附件归属、审核闭环、事务和完整备份恢复工具已实现；真实浏览器与服务器验收仍未完成，不能据此直接开放无访问限制的公网入口。

**已通过项目及其附件允许匿名读取。** 关闭注册不能阻止访客阅读已公开成果；存放公司资料前必须部署经过批准的网络访问控制、VPN 或身份网关。

以下是操作说明，不表示已在你的云服务器部署或测试。服务器操作系统、域名和登录方式尚未确认；服务器章节仅适用于已经准备好 Node.js 和 Git 的 Linux 主机。不要把这些命令用于未知环境，不会要求你开放防火墙或修改已有站点。

**Node.js 最低 22**（`better-sqlite3` 13.x 预编译二进制按 N-API 10 构建，Node 20 只有 9，会在建库时原生崩溃、退出码 `-1073741819` 且无 JS 报错）。本轮 Windows 构建使用 Node.js 24，建议试用环境保持 Node.js 24，并使用仓库锁文件安装依赖。首次安装依赖需要访问包仓库。

## 一、Windows 本地电脑

### 1. 进入项目并检查工具

使用 **PowerShell**：

```powershell
Set-Location "D:\lzb-projects\innovation-hub"
node --version
npm --version
git status --short
```

本机已有源代码，不需要重新 clone。不要覆盖未提交修改。后续命令除另行说明外都在项目根目录执行。

### 2. 配置环境，只在文件缺失时复制

```powershell
if (-not (Test-Path ".\server\.env")) {
  Copy-Item ".\server\.env.example" ".\server\.env"
}
notepad ".\server\.env"
```

以下仅为本机 HTTP / SSH 隧道试用配置（修改已有行，不要重复追加）。使用已构建文件，但运行模式设为 development，使受保护附件的会话 Cookie 能在本机 HTTP 下工作；不得用此模式直接提供内网或公网远程 HTTP 访问。正式入口必须 HTTPS 并切换为 production。

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=3001
ALLOW_REGISTRATION=false
SEED_DEMO_DATA=false
MIN_PASSWORD_LENGTH=8
CORS_ORIGIN=
OPENAI_API_KEY=
```

另须设置 `JWT_SECRET` 和 `ADMIN_INITIAL_PASSWORD`，不能保留模板中的中文占位值，也不要使用示例弱密码。可在终端分别生成两个随机值，第一条结果填入 JWT_SECRET，第二条结果作为首次管理员密码，并妥善保管：

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"
```

不要把真实密钥、密码粘贴到聊天或提交 Git。已有数据库的 AI 设置可能覆盖环境变量，需在后台确认 AI 处于关闭状态。修改 JWT_SECRET 会使已有登录令牌失效。

### 3. 安装、构建和首次初始化

先在运行旧后端的终端按 `Ctrl+C` 正常停止服务，确认没有其他进程访问同一数据库；不要同时启动开发后端和构建后端。

依次执行，每条成功后再执行下一条：

```powershell
npm ci --prefix server
npm ci --prefix client
npm run build
```

仅当 `server/data/innovation.db` **不存在**，且已经把 `SEED_DEMO_DATA` 设置为 `false` 时，初始化管理员：

```powershell
if (-not (Test-Path ".\server\data\innovation.db")) {
  npm run seed
} else {
  Write-Host "已有数据库，跳过初始化；不会覆盖已有账号与数据。"
}
```

默认管理员用户名为 `admin`；首次密码是你刚配置的值。已有管理员仍使用原密码；重跑 seed 不会重置密码。如果已有空库但未创建管理员，应在确认备份、停止服务并检查配置后再执行普通 seed。

**禁止为了显示演示内容而直接执行 `npm run seed:demo`：它会删除已有创新域数据。** 如确需演示数据，必须另建独立试验副本，并保持离线/隔离访问。

### 4. 启动构建后的应用

```powershell
Set-Location ".\server"
$env:NODE_ENV = "development"
$env:HOST = "127.0.0.1"
npm start
```

保持此终端打开，浏览器访问：

**http://127.0.0.1:3001/**

另开一个 PowerShell 验证：

```powershell
Invoke-RestMethod "http://127.0.0.1:3001/api/health"
```

预期服务正常返回健康检查 JSON，首页可打开。新数据库只有管理员、没有项目，空列表是正常状态。管理员可在后台创建试用账号，再使用虚构内容投稿、审核。

健康检查成功应为 `{"status":"ok","database":"connected"}`，不代表全部功能验收通过。只监听本机时，同事不能直接通过你的电脑 IP 访问。正式运行应设置 `NODE_ENV=production` 并使用 HTTPS；不要为解决附件 Cookie 问题而关闭 Secure 或把 development 服务暴露公网。

若只想查看界面，可在根目录运行 `npm run preview:isolated`，访问终端显示的地址，使用终端显示的合成账号；它不使用现有数据，不能作为持久部署。

### 5. 需要开发热更新时

先停止上面的构建后端。再开两个 PowerShell，分别执行：

终端一：

```powershell
Set-Location "D:\lzb-projects\innovation-hub"
$env:NODE_ENV = "development"
$env:HOST = "127.0.0.1"
npm run dev:server
```

终端二：

```powershell
Set-Location "D:\lzb-projects\innovation-hub"
npm --prefix client run dev -- --host 127.0.0.1 --strictPort
```

访问 **http://127.0.0.1:5173/**。开发前端会把 `/api` 和 `/uploads` 转发到 3001 后端；不要将 Vite 开发服务暴露公网。

## 二、已有 Linux 云服务器：隔离试用

### 1. 前提

- 已有有效 SSH 登录方式和授权账号，Node.js 22+（推荐 24）、npm、Git 可用。
- 服务器应用仅绑定 `127.0.0.1:3001`，不新增安全组或防火墙入站规则。
- 不与其他实例共享数据库，不上传本机的真实业务数据库、附件或密钥。
- 有足够空间用于依赖、构建和备份；本轮没有做容量压测，不承诺特定并发量。

登录服务器后，用 **Bash** 检查：

```bash
node --version
npm --version
git --version
```

### 2. 在新目录准备代码

```bash
git clone https://github.com/Lzb20010410/innovation-hub.git "$HOME/innovation-hub-trial"
cd "$HOME/innovation-hub-trial"
git status --short
npm ci --prefix server
npm ci --prefix client
npm run build
```

每条命令成功后再继续。若目录已经存在，不要覆盖或删除，应检查它是否为已有实例；首次部署流程不适用于正在运行的实例。私有仓库需要你已有的 GitHub 访问权限，不要把访问令牌写进 clone 地址。

### 3. 安全配置和初始化

```bash
umask 077
test -e server/.env || cp server/.env.example server/.env
chmod 600 server/.env
nano server/.env
```

如没有 nano，使用你熟悉且已安装的编辑器。配置值与本地章节一致，重点是 `HOST=127.0.0.1`、`SEED_DEMO_DATA=false`、关闭注册、独立随机 JWT 密钥及管理员密码；不要复制本机正在使用的密钥。生成随机值可用前文的两条 `node -e` 命令。

在服务尚未启动时执行：

```bash
if [ ! -f server/data/innovation.db ]; then
  npm run seed
fi
```

### 4. 单实例启动

```bash
cd "$HOME/innovation-hub-trial/server"
NODE_ENV=development HOST=127.0.0.1 npm start
```

这是前台试运行：保持 SSH 会话打开，`Ctrl+C` 停止。断开会话后不保证继续运行；此步骤不安装进程守护或开机启动服务。先完成试用验收，后续再按确认的服务器环境设置单实例守护。

另一个 SSH 会话检查：

```bash
curl --fail http://127.0.0.1:3001/api/health
```

### 5. 在本机通过 SSH 隧道打开

在你电脑的新 **PowerShell** 中执行，交互输入真实 SSH 目标和端口，不需要把这些信息提交仓库：

```powershell
$sshTarget = Read-Host "输入已授权的 SSH 目标，格式为用户名@主机"
$sshPort = Read-Host "输入已确认的 SSH 端口"
ssh -N -o ExitOnForwardFailure=yes -p $sshPort -L 127.0.0.1:13001:127.0.0.1:3001 $sshTarget
```

首次连接按你的既有服务器指纹记录核对主机身份。已有 SSH config 别名也可作为目标；密钥认证沿用你的既有配置，不在文档中提供或收集私钥。

保持隧道终端打开，访问 **http://127.0.0.1:13001/**。HTTP 流量通过加密 SSH 隧道传输，应用端口不向公网开放。13001 被占用时改用另一个本机端口，并对应修改访问地址。

同事必须各自有管理员批准的 SSH 隧道访问方式；不要共享你的 SSH 私钥。这不是“任何同事只拿一个公网链接即可访问”的方案。若需只发一个地址，应先确认实际服务器环境，配置 HTTPS 与 VPN/身份网关等受控入口，再完成多角色验收。不要单纯开放 3001 端口。

隧道示例仍使用隔离试用模式，传输保护依赖 SSH；正式运行切换 production，其附件 Cookie 带 Secure，浏览器入口必须 HTTPS。当前没有设置反向代理信任规则，多个代理访客可能共享 IP 限流，正式反代时需按实际可信跳数配置，不能无条件信任任意转发头。

## 三、备份、更新与恢复

### 数据目录与单写锁

默认目录为 `server/data`，也可在 `server/.env` 指定 `DATA_DIR` 的绝对路径。数据库 `innovation.db` 与 `uploads` 必须放在同一数据目录，不能遗漏附件；以下命令中的源目录要替换为实际 DATA_DIR。

数据库引擎为 SQLite（`better-sqlite3`，预编译原生二进制，无需 node-gyp 编译），启用 WAL 日志与 `synchronous=FULL`：写入按页落盘，事务原子性由 SQLite 保证，不再整库导出覆写。WAL 依赖本地文件系统的共享内存支持，网络盘上会启用失败并明确报错。运行时数据目录会出现 `innovation.db-wal`、`innovation.db-shm` 两个边文件，正常停服（`closeDatabase`）会归档并清除它们，只留下完整的 `innovation.db`。仍不支持多实例共用目录，也不承诺断电绝对无损。应用、seed、备份和恢复使用 `.writer.lock` 排他锁：

- 维护前正常停服；禁止集群、共享网络盘、多实例、蓝绿并行或零停机 reload 共用目录。
- 遇到“数据目录已锁定”先查运行进程，不能反复重试或手工删锁。
- 异常退出遗留的锁由启动方自动接管：仅当锁内主机与本机一致、且 PID 对应进程确已退出（`process.kill(pid, 0)` 报 ESRCH）时才接管，并打印 `[dataLock]` 日志；属主仍在运行、主机不符或锁内容无法核实时一律拒绝。空锁（写入属主前被强杀）同样按残留处理。PID 可被复用，不能仅凭进程名判断；跨主机共享目录不在自动接管范围内。
- 工具不读取 `.env`，需要显式传入路径；先运行 `npm --prefix server run build`，避免使用旧构建。

### 完整备份

Windows 停服后，在项目根目录逐条执行，每条成功后再继续：

```powershell
New-Item -ItemType Directory -Force -Path ".\backups" | Out-Null
$backup = Join-Path ".\backups" ("trial-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
npm run backup:db -- ".\server\data" $backup
npm run verify:backup -- $backup
git rev-parse HEAD | Set-Content ($backup + ".revision.txt")
```

Linux 停服后，在项目根目录执行：

```bash
umask 077
mkdir -p backups
backup="backups/trial-$(date +%Y%m%d-%H%M%S)"
npm run backup:db -- server/data "$backup"
npm run verify:backup -- "$backup"
git rev-parse HEAD > "$backup.revision.txt"
```

父目录须存在，目标备份目录必须不存在，由工具创建。工具检查数据库完整性、外键、附件引用，并备份数据库、全部平面附件与 SHA256 清单 `manifest.json`；缺附件或校验失败不会报成功，不复制运行锁。

备份前工具会先把 WAL 归档进主文件（`wal_checkpoint(TRUNCATE)`），因此备份里的 `innovation.db` 自身完整，不含 `-wal`/`-shm`。**不要手工只拷 `innovation.db`**：服务运行中或异常退出后，最近的提交可能仍在 `innovation.db-wal` 里，只拷主文件会静默丢数据。要么用上面的命令，要么先正常停服再整目录复制。

另行保管环境配置、对应源码版本和未提交改动；版本号本身无法恢复未提交代码。数据库可能含 AI 密钥，备份不加密，应限制权限并另存到受控独立存储。校验值检测损坏，不证明来源可信，仅恢复自己保管的可信备份。

### 恢复到新目录

继续使用上面的 `$backup` 变量，确保目标目录从未存在。Windows：

```powershell
$restored = Join-Path ".\backups" ("restored-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
npm run restore:db -- $backup $restored
Resolve-Path $restored
```

Linux：

```bash
restored="backups/restored-$(date +%Y%m%d-%H%M%S)"
npm run restore:db -- "$backup" "$restored"
realpath "$restored"
```

工具恢复数据库和附件到新目录并校验，不覆盖原目录，也不自动切换应用。先保持服务停止，在隔离副本核对账号、项目、审核历史与附件，再把 `DATA_DIR` 改为验收通过的新目录绝对路径。

**重新开放前必须生成并更换 JWT_SECRET**：旧备份包含历史令牌版本，沿用旧 JWT 密钥可能使已撤销会话重新有效。恢复也会还原旧账号状态与 AI 配置，应复核停用账号、权限和外发开关，必要时重新停用/改密；不要把备份恢复当作回滚账号安全状态的捷径。

保留原数据和备份，确认新实例、附件与登录均正常后再制定清理策略，不提供覆盖唯一副本的恢复命令。数据库可读与校验通过不等于业务恢复已验收。

### 更新

检查 `git status --short`，先保留/处理本地修改；停服备份后再 `git pull --ff-only`、锁文件安装依赖、`npm test`、`npm run build`，全部成功后单实例启动。已有数据通过增量迁移补字段，不把 seed 当升级步骤。失败时保持原数据和备份，不运行演示初始化或强制 reset；旧版本不保证能直接读取升级后的库。

`backup-db.sh` / `restore-db.sh` 现在只是新工具的 Bash 入口，也要求显式源/目标路径，不支持覆盖旧库或自动选择“最新”备份。Docker/PM2/Nginx 示例尚未按实际环境验收，不建议直接执行一键发布脚本。

## 四、验收与正式使用门槛

每次升级都应使用虚构数据检查：

- 首页/目录查询、分类、排序、空结果、分页。
- 点击项目打开阅读器、章节滚动、展开/关闭、分享独立链接、手机窄屏。
- 管理员创建账号，普通用户投稿，评审通过/驳回，通知与讨论状态刷新。
- 附件上传、预览、下载、授权删除，以及不存在附件返回 404。
- 未登录、不同用户、不同角色访问草稿与附件时均有正确的服务端拒绝结果。
- AI 关闭、无密钥、真实调用失败时的标识与行为正确；真实服务测试需要另行授权。
- 在隔离副本完成数据和附件的备份恢复。

权限拒绝、重提再审、事务故障、恢复完整性等已有隔离自动化回归，但不能把这些结果勾选为真实 UI 验收。当前可见浏览器视口不可用，缺少实际点击/截图、手机和完整多角色浏览器验收，构建仍有包体积警告。

本机可执行 `npm test` 复现服务端 HTTP/事务/维护与前端组件事件处理检查，再执行 `npm run build`。所有真实 AI 调用都需额外确认；测试中的模型响应来自本机假服务，不代表提供商连接已验证。

正式使用前还需完成：桌面和移动端多角色验收、部署机备份恢复演练、依赖安全复核与附件扫描策略、HTTPS/受控访问、日志监控、单实例守护和实际容量测试。管理员应准备至少一个独立评审账号，不能自审自己的投稿或批量导入。

**已有云服务器可以减少新增基础设施费用，但不能替代上述验收。** 本轮仅修改本地源码与说明，未部署云服务器；在确认并同步本轮版本前，远端 clone 也不会自动包含这些改动。
