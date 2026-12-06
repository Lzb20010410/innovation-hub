const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createFixture } = require('./test-server.cjs');

async function fixture(t) {
  const f = createFixture(); t.after(() => f.cleanup());
  await f.database.initDatabase();
  f.dataDir = path.join(f.serverDir, 'data');
  f.database.run('INSERT INTO users (username,password,display_name) VALUES (?,?,?)', ['fixture', 'synthetic hash', 'Fixture']);
  f.database.run('INSERT INTO innovations (title,summary,content,category,author_id) VALUES (?,?,?,?,?)', ['Fixture', 'Summary', 'Body', '其他', 1]);
  fs.mkdirSync(path.join(f.dataDir, 'uploads'), { recursive: true });
  fs.writeFileSync(path.join(f.dataDir, 'uploads', 'fixture.txt'), 'Synthetic attachment');
  f.database.run('INSERT INTO attachments (innovation_id,stored_name,original_name) VALUES (?,?,?)', [1, 'fixture.txt', 'Fixture.txt']);
  return f;
}

test('ordinary seed validates configuration before creating any database', async t => {
  const f = createFixture(); t.after(() => f.cleanup());
  const data = path.join(f.serverDir, 'data');
  for (const invalid of [
    { JWT_SECRET: 'short' },
    { ADMIN_INITIAL_PASSWORD: '请设置强密码' },
    { NODE_ENV: 'development', ADMIN_INITIAL_PASSWORD: '请替换为随机字符串' },
    { NODE_ENV: 'development', ADMIN_INITIAL_PASSWORD: 'x'.repeat(73) },
    { MIN_PASSWORD_LENGTH: '8abc' },
  ]) {
    const result = spawnSync(process.execPath, [path.join(f.dist, 'seed.js')], {
      cwd: f.serverDir, encoding: 'utf8', timeout: 15000,
      env: { ...process.env, NODE_ENV: 'production', DATA_DIR: data, JWT_SECRET: 'fixture-jwt-only-for-maintenance-tests', ADMIN_INITIAL_PASSWORD: 'Fixture-seed-password-729!', MIN_PASSWORD_LENGTH: '8', SEED_DEMO_DATA: 'false', ...invalid },
    });
    assert.equal(result.status, 1, 'unsafe configuration must stop ordinary seed');
    assert.equal(fs.existsSync(path.join(data, 'innovation.db')), false);
  }
});

test('ordinary seed creates only the administrator and never resets an existing password', async t => {
  const f = createFixture(); t.after(() => f.cleanup());
  const data = path.join(f.serverDir, 'data');
  let firstHash;
  for (const password of ['Fixture-seed-password-729!', 'Different-fixture-password-729!']) {
    const result = spawnSync(process.execPath, [path.join(f.dist, 'seed.js')], {
      cwd: f.serverDir, encoding: 'utf8', timeout: 15000,
      env: { ...process.env, NODE_ENV: 'production', DATA_DIR: data, JWT_SECRET: 'fixture-jwt-only-for-maintenance-tests', ADMIN_INITIAL_PASSWORD: password, MIN_PASSWORD_LENGTH: '8', SEED_DEMO_DATA: 'false' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(path.join(data, '.writer.lock')), false);
    await f.database.initDatabase();
    const users = f.database.queryAll('SELECT username, password FROM users');
    assert.equal(users.length, 1); assert.equal(users[0].username, 'admin');
    firstHash ??= users[0].password;
    assert.equal(users[0].password, firstHash);
    assert.equal(f.database.queryOne('SELECT COUNT(*) AS count FROM innovations').count, 0);
    f.database.closeDatabase();
  }
});

test('running database holds an exclusive lock that is released by close', async t => {
  const f = await fixture(t);
  const { acquireDataLock } = f.load('utils/dataLock.js');
  assert.throws(() => acquireDataLock(f.dataDir), /lock|锁|运行/i);
  f.database.closeDatabase();
  const release = acquireDataLock(f.dataDir);
  assert.throws(() => acquireDataLock(f.dataDir), /lock|锁|运行/i);
  release(); release();
  const again = acquireDataLock(f.dataDir); again();
});

function exitedPid() {
  const result = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  return result.pid;
}

function writeLock(directory, owner) {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, '.writer.lock'), typeof owner === 'string' ? owner : JSON.stringify(owner));
}

test('a lock left by an exited process is taken over automatically', async t => {
  const f = createFixture(); t.after(() => f.cleanup());
  const data = path.join(f.serverDir, 'data');
  const { acquireDataLock } = f.load('utils/dataLock.js');
  writeLock(data, { pid: exitedPid(), host: os.hostname(), nonce: 'stale', createdAt: new Date().toISOString() });
  const release = acquireDataLock(data);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, '.writer.lock'), 'utf8')).pid, process.pid);
  assert.throws(() => acquireDataLock(data), /lock|锁|运行/i);
  release();
  assert.equal(fs.existsSync(path.join(data, '.writer.lock')), false);
});

test('a lock emptied by a kill before the owner was recorded is taken over', async t => {
  const f = createFixture(); t.after(() => f.cleanup());
  const data = path.join(f.serverDir, 'data');
  const { acquireDataLock } = f.load('utils/dataLock.js');
  writeLock(data, '');
  const release = acquireDataLock(data);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, '.writer.lock'), 'utf8')).pid, process.pid);
  release();
});

test('a live owner, a foreign host, and unreadable content still refuse the lock', async t => {
  const f = createFixture(); t.after(() => f.cleanup());
  const data = path.join(f.serverDir, 'data');
  const { acquireDataLock } = f.load('utils/dataLock.js');
  const base = { host: os.hostname(), nonce: 'fixture', createdAt: new Date().toISOString() };
  for (const owner of [
    { ...base, pid: process.pid },
    { ...base, pid: exitedPid(), host: 'another-machine' },
    'not json at all',
  ]) {
    writeLock(data, owner);
    assert.throws(() => acquireDataLock(data), /lock|锁|运行/i);
    assert.equal(fs.existsSync(path.join(data, '.writer.lock')), true);
  }
});

test('initDatabase recovers from a stale lock left by a forced exit', async t => {
  const f = await fixture(t);
  f.database.closeDatabase();
  writeLock(f.dataDir, { pid: exitedPid(), host: os.hostname(), nonce: 'stale', createdAt: new Date().toISOString() });
  await f.database.initDatabase();
  assert.equal(f.database.queryOne('SELECT COUNT(*) AS count FROM innovations').count, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.dataDir, '.writer.lock'), 'utf8')).pid, process.pid);
});

test('backup refuses a live writer, then preserves database and uploads together', async t => {
  const f = await fixture(t);
  const { backupData, verifyBackup, restoreData } = f.load('utils/backup.js');
  const backup = path.join(f.root, 'backup');
  await assert.rejects(() => backupData(f.dataDir, backup), /lock|锁|运行/i);
  assert.equal(fs.existsSync(backup), false);
  f.database.closeDatabase();
  await backupData(f.dataDir, backup);
  await verifyBackup(backup);
  const restored = path.join(f.root, 'restored');
  await restoreData(backup, restored);
  assert.deepEqual(fs.readFileSync(path.join(restored, 'innovation.db')), fs.readFileSync(path.join(f.dataDir, 'innovation.db')));
  assert.equal(fs.readFileSync(path.join(restored, 'uploads/fixture.txt'), 'utf8'), 'Synthetic attachment');
  assert.equal(fs.existsSync(path.join(backup, '.writer.lock')), false);
  await assert.rejects(() => restoreData(backup, restored), /存在|exist/i);
});

test('backup captures commits still resident in the write-ahead log after a forced exit', async t => {
  const f = await fixture(t);
  const { backupData, restoreData } = f.load('utils/backup.js');
  f.database.run('INSERT INTO users (username,password,display_name) VALUES (?,?,?)', ['wal-only', 'synthetic hash', 'WAL Only']);
  assert.ok(fs.statSync(path.join(f.dataDir, 'innovation.db-wal')).size > 0,
    'the newest commit must still be in the WAL for this test to mean anything');

  // Model a force-killed app: an unrecovered WAL beside the main file and a lock whose owner is gone.
  const crashed = path.join(f.root, 'crashed');
  fs.mkdirSync(crashed);
  for (const name of ['innovation.db', 'innovation.db-wal']) fs.copyFileSync(path.join(f.dataDir, name), path.join(crashed, name));
  fs.cpSync(path.join(f.dataDir, 'uploads'), path.join(crashed, 'uploads'), { recursive: true });
  writeLock(crashed, { pid: exitedPid(), host: os.hostname(), nonce: 'crashed', createdAt: new Date().toISOString() });

  const backup = path.join(f.root, 'wal-backup');
  await backupData(crashed, backup);
  const restored = path.join(f.root, 'wal-restored');
  await restoreData(backup, restored);
  const Database = f.dependency('better-sqlite3');
  const copy = new Database(path.join(restored, 'innovation.db'));
  try {
    assert.deepEqual(copy.prepare('SELECT username FROM users ORDER BY id').all(),
      [{ username: 'fixture' }, { username: 'wal-only' }]);
  } finally { copy.close(); }
});

test('restore locks the destination throughout copying and releases it after verification', async t => {
  const f = await fixture(t);
  const { backupData, restoreData } = f.load('utils/backup.js');
  const { acquireDataLock } = f.load('utils/dataLock.js');
  f.database.closeDatabase();
  const backup = path.join(f.root, 'backup'); await backupData(f.dataDir, backup);
  const destination = path.join(f.root, 'restored');
  const original = fs.openSync;
  let checked = false;
  fs.openSync = function (file, ...args) {
    if (file === path.join(destination, 'innovation.db')) {
      checked = true;
      assert.throws(() => acquireDataLock(destination), /lock|锁|运行/i);
    }
    return original.call(this, file, ...args);
  };
  try { await restoreData(backup, destination); }
  finally { fs.openSync = original; }
  assert.equal(checked, true);
  assert.equal(fs.existsSync(path.join(destination, '.writer.lock')), false);
  acquireDataLock(destination)();
});

test('tampering and missing attachments fail verification without creating a restored directory', async t => {
  const f = await fixture(t);
  const { backupData, verifyBackup, restoreData } = f.load('utils/backup.js');
  f.database.closeDatabase();
  const backup = path.join(f.root, 'backup'); await backupData(f.dataDir, backup);
  fs.writeFileSync(path.join(backup, 'uploads/fixture.txt'), 'Tampered');
  await assert.rejects(() => verifyBackup(backup));
  const destination = path.join(f.root, 'restore-failed');
  await assert.rejects(() => restoreData(backup, destination));
  assert.equal(fs.existsSync(destination), false);
});

test('backup fails when database references a missing physical attachment', async t => {
  const f = await fixture(t);
  const { backupData } = f.load('utils/backup.js');
  f.database.closeDatabase(); fs.unlinkSync(path.join(f.dataDir, 'uploads/fixture.txt'));
  const backup = path.join(f.root, 'incomplete');
  await assert.rejects(() => backupData(f.dataDir, backup), /附件|attachment/i);
  assert.equal(fs.existsSync(backup), false);
});

test('manifest paths cannot escape the backup and existing output is never overwritten', async t => {
  const f = await fixture(t);
  const { backupData, verifyBackup } = f.load('utils/backup.js');
  f.database.closeDatabase();
  const backup = path.join(f.root, 'backup'); await backupData(f.dataDir, backup);
  await assert.rejects(() => backupData(f.dataDir, backup), /存在|exist/i);
  const manifestPath = path.join(backup, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.files.push({ path: '../outside.txt', sha256: '0'.repeat(64), size: 0 });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  await assert.rejects(() => verifyBackup(backup), /路径|path/i);
});

test('unknown API routes and malformed JSON return bounded JSON errors; health checks actual database', async t => {
  const f = await fixture(t); f.database.closeDatabase(); const origin = await f.start();
  const health = await fetch(origin + '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(Object.keys(await health.json()).sort(), ['database', 'status']);
  const unknown = await fetch(origin + '/api/does-not-exist');
  assert.equal(unknown.status, 404); assert.match(unknown.headers.get('content-type'), /application\/json/);
  const invalid = await fetch(origin + '/api/auth/login', { method: 'POST', headers:{ 'Content-Type':'application/json' }, body:'{"private":"synthetic"' });
  assert.equal(invalid.status, 400); assert.match(invalid.headers.get('content-type'), /application\/json/);
  assert.doesNotMatch(await invalid.text(), /synthetic|SyntaxError|stack/);
});
