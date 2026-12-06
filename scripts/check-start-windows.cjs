// 一键启动脚本的纯逻辑检查：临时目录，不触碰真实 .env / 数据库，不安装依赖。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { envContent, ensureEnvFile, readEnvValue, checkEnv, isTransientEsbuildFailure, runBuild } = require('./start-windows.cjs');

function tempServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'start-win-'));
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('生成的配置满足启动与 seed 校验，且默认安全', () => {
  const content = envContent('Trial-pass-123');
  const values = Object.fromEntries(content.split(/\r?\n/).filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  assert.equal(values.NODE_ENV, 'development');
  assert.equal(values.HOST, '127.0.0.1');
  assert.equal(values.ALLOW_REGISTRATION, 'false');
  assert.equal(values.SEED_DEMO_DATA, 'false');
  assert.equal(values.ADMIN_INITIAL_PASSWORD, 'Trial-pass-123');
  assert(values.JWT_SECRET.length >= 32);
  assert(!['请替换为随机字符串', 'innovation-hub-secret'].includes(values.JWT_SECRET));
  assert.notEqual(envContent('Trial-pass-123').match(/JWT_SECRET=(.+)/)[1], values.JWT_SECRET, '每次生成的密钥必须随机');
  assert(!content.includes('OPENAI_API_KEY='), '不预填任何 AI 密钥');
});

test('拒绝弱密码与模板占位密码，接受合法中文密码', () => {
  for (const bad of ['', 'short', 'admin123', '请设置强密码', '请替换为随机字符串', 'x'.repeat(73), '密'.repeat(25)]) {
    assert.throws(() => envContent(bad), /密码/, `必须拒绝: ${bad.slice(0, 10)}`);
  }
  assert(envContent('密码足够长123').includes('ADMIN_INITIAL_PASSWORD=密码足够长123'));
});

test('已有 .env 一个字节都不改；缺失时才创建', () => {
  const t = tempServer();
  try {
    fs.writeFileSync(path.join(t.dir, '.env'), 'NODE_ENV=production\nJWT_SECRET=existing\n');
    assert.equal(ensureEnvFile(t.dir, 'Trial-pass-123'), false);
    assert.equal(fs.readFileSync(path.join(t.dir, '.env'), 'utf8'), 'NODE_ENV=production\nJWT_SECRET=existing\n');
    fs.rmSync(path.join(t.dir, '.env'));
    assert.equal(ensureEnvFile(t.dir, 'Trial-pass-123'), true);
    assert.equal(readEnvValue(t.dir, 'ADMIN_INITIAL_PASSWORD'), 'Trial-pass-123');
    assert.equal(readEnvValue(t.dir, 'PORT'), '3001');
    assert.equal(readEnvValue(t.dir, 'MISSING'), undefined);
  } finally { t.cleanup(); }
});

test('启动前拦截不合法的密码策略并给出可操作提示', () => {
  const t = tempServer();
  try {
    for (const bad of ['6', '0', '73', 'abc', '8.5', '']) {
      fs.writeFileSync(path.join(t.dir, '.env'), `MIN_PASSWORD_LENGTH=${bad}\n`);
      assert.throws(() => checkEnv(t.dir), /MIN_PASSWORD_LENGTH/, `必须拦截: ${bad}`);
    }
    for (const good of ['8', '72', '12']) {
      fs.writeFileSync(path.join(t.dir, '.env'), `MIN_PASSWORD_LENGTH=${good}\n`);
      checkEnv(t.dir);
    }
    fs.writeFileSync(path.join(t.dir, '.env'), 'NODE_ENV=development\n');
    checkEnv(t.dir);
  } finally { t.cleanup(); }
});

test('密码含换行等控制字符时拒绝，避免破坏 .env 结构', () => {
  for (const bad of ['abc\nINJECT=1', 'abc\rdef123', 'abc\u0000def12']) {
    assert.throws(() => envContent(bad), /密码/);
  }
});

const ESBUILD_ERROR_1 = String.raw`error during build:
[vite:esbuild-transpile] remove C:\Users\Admin\AppData\Local\Temp\esbuild-953319b6688cf4605f36d2e3b281cc2280b25db75eb3faef1ec51853074787eb: Access is denied.
    at D:\lzb-projects\innovation-hub\client\node_modules\esbuild\lib\main.js:718:38`;
const ESBUILD_ERROR_2 = String.raw`✗ Build failed in 4.04s
error during build: [vite:esbuild-transpile] remove C:\Users\Admin\AppData\Local\Temp\esbuild-8f7cb99b068fff925922877d775969ad3fcfda257672eb017009ab5778ab1fa8: Access is denied.`;

test('仅把 esbuild 临时文件删除被拒识别为可重试的瞬时失败', () => {
  assert.equal(isTransientEsbuildFailure(ESBUILD_ERROR_1), true);
  assert.equal(isTransientEsbuildFailure(ESBUILD_ERROR_2), true);
  assert.equal(isTransientEsbuildFailure('error during build: Rollup failed to resolve import "x" from "src/App.tsx"'), false);
  assert.equal(isTransientEsbuildFailure('error TS2345: Argument of type string is not assignable'), false);
  assert.equal(isTransientEsbuildFailure('remove C:\\Users\\Admin\\file.txt: Access is denied.'), false, '非 esbuild 临时文件的拒绝不应重试');
  assert.equal(isTransientEsbuildFailure(''), false);
});

function tempScript(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'start-win-build-'));
  const counter = path.join(dir, 'attempts.txt');
  const script = path.join(dir, 'fake-build.cjs');
  fs.writeFileSync(script, `const fs = require('fs');
const counter = ${JSON.stringify(counter)};
const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) + 1 : 1;
fs.writeFileSync(counter, String(n));
${body}
`);
  const silent = { write() {} };
  return {
    dir, script, silent,
    attempts: () => Number(fs.readFileSync(counter, 'utf8')),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('esbuild 瞬时失败自动重试直至构建成功', () => {
  const t = tempScript(`if (n < 3) { console.error(${JSON.stringify(ESBUILD_ERROR_1)}); process.exit(1); }
console.log('built ok');`);
  try {
    runBuild(process.execPath, [t.script], t.dir, t.silent, t.silent);
    assert.equal(t.attempts(), 3, '前两次瞬时失败后第三次成功');
  } finally { t.cleanup(); }
});

test('普通构建失败不重试，立即抛错', () => {
  const t = tempScript(`console.error('error TS2345: type mismatch'); process.exit(1);`);
  try {
    assert.throws(() => runBuild(process.execPath, [t.script], t.dir, t.silent, t.silent), /失败/);
    assert.equal(t.attempts(), 1, '非瞬时错误只跑一次');
  } finally { t.cleanup(); }
});

test('esbuild 瞬时失败持续出现时最多重试两次后抛错', () => {
  const t = tempScript(`console.error(${JSON.stringify(ESBUILD_ERROR_2)}); process.exit(1);`);
  try {
    assert.throws(() => runBuild(process.execPath, [t.script], t.dir, t.silent, t.silent), /失败/);
    assert.equal(t.attempts(), 3, '共尝试 3 次（1 次原始 + 2 次重试）');
  } finally { t.cleanup(); }
});