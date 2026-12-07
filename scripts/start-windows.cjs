// Windows 一键启动：装依赖 → 首次生成 .env → 构建 → 首次 seed → 启动并打开浏览器。
// 已有 .env 与数据库绝不修改；不写入演示数据。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const readline = require('node:readline');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const PLACEHOLDERS = ['admin123', '请设置强密码', '请替换为随机字符串'];

function assertPassword(password) {
  if (typeof password !== 'string' || /[\u0000-\u001f]/.test(password)
    || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72
    || PLACEHOLDERS.includes(password.trim())) {
    throw new Error('密码需为 8..72 UTF-8 字节、不含控制字符，且不能是默认值或模板占位值');
  }
}

function envContent(password) {
  assertPassword(password);
  return [
    '# 由 启动.bat 首次生成；之后脚本不再改动本文件',
    'NODE_ENV=development',
    'PORT=3001',
    'HOST=127.0.0.1',
    `JWT_SECRET=${crypto.randomBytes(48).toString('base64url')}`,
    'ALLOW_REGISTRATION=false',
    'CORS_ORIGIN=',
    'BODY_LIMIT=10mb',
    `ADMIN_INITIAL_PASSWORD=${password}`,
    'SEED_DEMO_DATA=false',
    'MIN_PASSWORD_LENGTH=8',
    '',
  ].join('\r\n');
}

function ensureEnvFile(serverDir, password) {
  const file = path.join(serverDir, '.env');
  if (fs.existsSync(file)) return false;
  fs.writeFileSync(file, envContent(password), { encoding: 'utf8', mode: 0o600 });
  return true;
}

function readEnvValue(serverDir, key) {
  const file = path.join(serverDir, '.env');
  if (!fs.existsSync(file)) return undefined;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.startsWith(key + '=')) return line.slice(key.length + 1);
  }
  return undefined;
}

function checkEnv(serverDir) {
  const min = readEnvValue(serverDir, 'MIN_PASSWORD_LENGTH');
  if (min !== undefined && (!/^\d+$/.test(min) || Number(min) < 8 || Number(min) > 72)) {
    throw new Error(`server/.env 中 MIN_PASSWORD_LENGTH=${min} 不合法，请改为 8..72 的整数（推荐 8）后重新双击启动`);
  }
}

// 原生崩溃退出码是负数，cmd 的 if errorlevel 1 只判 >=1，故统一归一化成 0/1。
function normalizeExitCode(code) {
  return code === 0 ? 0 : 1;
}

function resolveCommand(command, args) {
  let executable = command, finalArgs = args, shell = false;
  if (command === 'npm') {
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (fs.existsSync(npmCli)) { executable = process.execPath; finalArgs = [npmCli, ...args]; }
    else shell = process.platform === 'win32';
  }
  return { executable, finalArgs, shell };
}

function run(command, args, cwd) {
  const { executable, finalArgs, shell } = resolveCommand(command, args);
  const result = spawnSync(executable, finalArgs, { cwd, stdio: 'inherit', shell });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} 失败（退出码 ${result.status}）`);
}

// Windows 上杀毒软件可能瞬时锁住 esbuild 的随机名临时输出文件，导致删除被拒、构建失败。
// 这类失败重跑即可恢复；其他构建错误照常抛出，不做无差别重试。
function isTransientEsbuildFailure(output) {
  return /esbuild-[0-9a-f]{16,}[^\n]*Access is denied/i.test(output || '');
}

function runBuild(command, args, cwd, out = process.stdout, err = process.stderr) {
  const { executable, finalArgs, shell } = resolveCommand(command, args);
  for (let attempt = 1; ; attempt++) {
    const result = spawnSync(executable, finalArgs, { cwd, shell, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (result.stdout) out.write(result.stdout);
    if (result.stderr) err.write(result.stderr);
    if (result.status === 0) return;
    if (attempt <= 2 && isTransientEsbuildFailure(`${result.stdout || ''}${result.stderr || ''}`)) {
      out.write('==> esbuild 临时文件被占用（多为杀毒软件瞬时锁定），自动重试构建...\n');
      continue;
    }
    throw new Error(`${command} ${args.join(' ')} 失败（退出码 ${result.status}）`);
  }
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, answer => { rl.close(); resolve(answer); }));
}

function waitHealthy(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 2000 }, res => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => {
          if (res.statusCode === 200 && body.includes('"connected"')) return resolve();
          retry();
        });
      });
      req.on('error', retry);
      req.on('timeout', () => { req.destroy(); retry(); });
    };
    const retry = () => Date.now() < deadline ? setTimeout(probe, 500) : reject(new Error('服务未在预期时间内就绪'));
    probe();
  });
}

async function main() {
  const serverDir = path.join(root, 'server');
  const clientDir = path.join(root, 'client');
  console.log('==> 检查依赖（首次运行需联网安装，请稍候）...');
  for (const dir of [serverDir, clientDir]) {
    if (!fs.existsSync(path.join(dir, 'node_modules'))) run('npm', ['install'], dir);
  }

  if (!fs.existsSync(path.join(serverDir, '.env'))) {
    console.log('==> 首次运行：请设置管理员 admin 的初始密码（8..72 字节，登录后请尽快修改）');
    for (;;) {
      const password = (await ask('    初始密码: ')).trim();
      try { ensureEnvFile(serverDir, password); break; }
      catch (error) { console.log('    ' + error.message); }
    }
    console.log('    已生成 server/.env（随机密钥，仅本机访问，关闭注册，不写演示数据）');
  }

  checkEnv(serverDir);
  console.log('==> 构建前后端（保证运行的是当前代码）...');
  runBuild('npm', ['run', 'build'], clientDir);
  runBuild('npm', ['run', 'build'], serverDir);

  const dataDir = readEnvValue(serverDir, 'DATA_DIR') || path.join(serverDir, 'data');
  if (!fs.existsSync(path.join(dataDir, 'innovation.db'))) {
    console.log('==> 首次运行：创建管理员账号（不写入演示数据）...');
    run(process.execPath, [path.join(serverDir, 'dist', 'seed.js')], serverDir);
  }

  const port = Number(readEnvValue(serverDir, 'PORT') || 3001);
  console.log(`==> 启动服务 http://127.0.0.1:${port} （关闭本窗口即停止服务）`);
  const child = spawn(process.execPath, [path.join(serverDir, 'dist', 'index.js')], { cwd: serverDir, stdio: 'inherit' });
  let stopping = false;
  const stop = () => { stopping = true; child.kill(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  child.once('exit', (code, signal) => {
    if (stopping) {
      console.log('\n==> 服务已停止。');
      process.exitCode = 0;
      return;
    }
    console.error(`\n==> 服务进程退出（退出码 ${code}${signal ? `，信号 ${signal}` : ''}），窗口保留以便查看上面的报错。`);
    console.error('    负数退出码（如 -1073741819）多为原生崩溃：先确认 Node.js 22+，再排查安全软件拦截。');
    process.exitCode = normalizeExitCode(code);
  });
  try {
    await waitHealthy(port, 30000);
    spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${port}`], { stdio: 'ignore', detached: true }).unref();
  } catch (error) {
    console.error('启动失败：' + error.message);
    child.kill();
    process.exitCode = 1;
  }
}

module.exports = { envContent, ensureEnvFile, readEnvValue, checkEnv, normalizeExitCode, isTransientEsbuildFailure, runBuild };
if (require.main === module) {
  main().catch(error => { console.error('启动失败：' + error.message); process.exitCode = 1; });
}