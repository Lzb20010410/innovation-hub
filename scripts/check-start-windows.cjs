// 一键启动脚本的纯逻辑检查：临时目录，不触碰真实 .env / 数据库，不安装依赖。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { envContent, ensureEnvFile, readEnvValue, checkEnv } = require('./start-windows.cjs');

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