const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createFixture } = require('./test-server.cjs');

// Never let an inherited DATA_DIR redirect these tests outside their temporary tree.
async function fixture(t, initialize = true) {
  const previous = process.env.DATA_DIR;
  let result;
  try {
    delete process.env.DATA_DIR;
    result = createFixture();
  } finally {
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
  }
  t.after(() => result.cleanup());
  result.dataDir = path.join(result.serverDir, 'data');
  result.dbPath = path.join(result.dataDir, 'innovation.db');
  assert.ok(!path.relative(result.root, result.dbPath).startsWith('..'));
  if (initialize) await result.database.initDatabase();
  return result;
}

function insertUser(database, name = 'fixture-user') {
  return database.run('INSERT INTO users (username, password, display_name) VALUES (?, ?, ?)',
    [name, 'fake-password-hash', 'Fixture User']);
}

function insertProject(database, authorId, title = 'Fixture project') {
  return database.run('INSERT INTO innovations (title, summary, content, category, author_id) VALUES (?, ?, ?, ?, ?)',
    [title, 'Fixture summary', 'Fixture content', '技术创新', authorId]);
}

async function diskRows(f, sql) {
  const SQL = await f.dependency('sql.js')();
  const disk = new SQL.Database(fs.readFileSync(f.dbPath));
  try {
    return disk.exec(sql)[0]?.values || [];
  } finally {
    disk.close();
  }
}

test('transaction exceptions restore memory and leave the disk byte-for-byte unchanged', async t => {
  const f = await fixture(t);
  const before = fs.readFileSync(f.dbPath);
  const failure = new Error('fixture rollback');
  assert.throws(() => f.database.transaction(() => {
    const user = insertUser(f.database);
    insertProject(f.database, user.lastId);
    throw failure;
  }), error => error === failure);
  assert.equal(f.database.queryOne('SELECT count(*) AS count FROM users').count, 0);
  assert.equal(f.database.queryOne('SELECT count(*) AS count FROM innovations').count, 0);
  assert.deepEqual(fs.readFileSync(f.dbPath), before);
  insertUser(f.database, 'after-rollback');
  assert.deepEqual(await diskRows(f, 'SELECT username FROM users'), [['after-rollback']]);
});

test('a successful multiwrite transaction persists once, after all related writes', async t => {
  const f = await fixture(t);
  const before = fs.readFileSync(f.dbPath);
  const originalRename = fs.renameSync;
  let writes = 0;
  fs.renameSync = function (source, destination) {
    if (path.resolve(destination) === f.dbPath) {
      writes++;
      assert.equal(path.dirname(source), f.dataDir);
      assert.notEqual(source, destination);
    }
    return originalRename.apply(this, arguments);
  };
  let result;
  try {
    result = f.database.transaction(() => {
      const user = insertUser(f.database);
      assert.equal(user.changes, 1);
      const project = insertProject(f.database, user.lastId);
      assert.equal(project.changes, 1);
      assert.ok(user.lastId > 0);
      assert.ok(project.lastId > 0);
      assert.deepEqual(fs.readFileSync(f.dbPath), before);
      return 'committed';
    });
  } finally {
    fs.renameSync = originalRename;
  }
  assert.equal(result, 'committed');
  assert.equal(writes, 1);
  assert.deepEqual(await diskRows(f, 'SELECT u.username, i.title FROM users u JOIN innovations i ON i.author_id = u.id'),
    [['fixture-user', 'Fixture project']]);
  assert.deepEqual(fs.readdirSync(f.dataDir), ['.writer.lock', 'innovation.db']);
});

test('foreign keys remain enforced after repeated exports and standalone saves', async t => {
  const f = await fixture(t);
  const user = insertUser(f.database);
  const project = insertProject(f.database, user.lastId);
  for (let index = 0; index < 3; index++) {
    f.database.run('UPDATE innovations SET views_count = views_count + 1 WHERE id = ?', [project.lastId]);
    f.database.saveDb();
    assert.equal(f.database.queryOne('PRAGMA foreign_keys').foreign_keys, 1);
    const before = fs.readFileSync(f.dbPath);
    assert.throws(() => insertProject(f.database, 999999), /FOREIGN KEY constraint failed/);
    assert.throws(() => f.database.run('DELETE FROM users WHERE id = ?', [user.lastId]), /FOREIGN KEY constraint failed/);
    assert.deepEqual(fs.readFileSync(f.dbPath), before);
  }
  assert.equal(f.database.queryOne('SELECT views_count FROM innovations').views_count, 3);
});

for (const grouped of [false, true]) {
  test(`failed rename restores disk and memory for ${grouped ? 'a transaction' : 'standalone run'}`, async t => {
    const f = await fixture(t);
    insertUser(f.database, 'retained');
    const before = fs.readFileSync(f.dbPath);
    const unrelated = path.join(f.dataDir, 'innovation.db.other-writer.tmp');
    fs.writeFileSync(unrelated, 'not our temporary file');
    const originalRename = fs.renameSync;
    const failure = Object.assign(new Error('fixture rename failure'), { code: 'EACCES' });
    fs.renameSync = function (source, destination) {
      if (path.resolve(destination) === f.dbPath) throw failure;
      return originalRename.apply(this, arguments);
    };
    try {
      assert.throws(() => {
        if (grouped) f.database.transaction(() => {
          const user = insertUser(f.database, 'not-committed');
          insertProject(f.database, user.lastId);
        });
        else insertUser(f.database, 'not-committed');
      }, error => error === failure);
    } finally {
      fs.renameSync = originalRename;
    }
    assert.deepEqual(fs.readFileSync(f.dbPath), before);
    assert.deepEqual(f.database.queryAll('SELECT username FROM users'), [{ username: 'retained' }]);
    assert.equal(f.database.queryOne('SELECT count(*) AS count FROM innovations').count, 0);
    assert.equal(f.database.queryOne('PRAGMA foreign_keys').foreign_keys, 1);
    assert.deepEqual(fs.readdirSync(f.dataDir).sort(), ['.writer.lock', 'innovation.db', 'innovation.db.other-writer.tmp']);
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'not our temporary file');
    insertUser(f.database, 'recovered');
    assert.deepEqual(await diskRows(f, 'SELECT username FROM users ORDER BY id'), [['retained'], ['recovered']]);
  });
}

test('a failed fsync never replaces the durable file and cleans its temporary file', async t => {
  const f = await fixture(t);
  const before = fs.readFileSync(f.dbPath);
  const originalOpen = fs.openSync;
  const originalFsync = fs.fsyncSync;
  const owned = new Set();
  const failure = new Error('fixture fsync failure');
  fs.openSync = function (filename) {
    const fd = originalOpen.apply(this, arguments);
    if (typeof filename === 'string' && path.dirname(filename) === f.dataDir && filename !== f.dbPath) owned.add(fd);
    return fd;
  };
  fs.fsyncSync = function (fd) {
    if (owned.has(fd)) throw failure;
    return originalFsync.apply(this, arguments);
  };
  try {
    assert.throws(() => insertUser(f.database), error => error === failure);
  } finally {
    fs.openSync = originalOpen;
    fs.fsyncSync = originalFsync;
  }
  assert.deepEqual(fs.readFileSync(f.dbPath), before);
  assert.equal(f.database.queryOne('SELECT count(*) AS count FROM users').count, 0);
  assert.deepEqual(fs.readdirSync(f.dataDir), ['.writer.lock', 'innovation.db']);
  insertUser(f.database, 'after-fsync-failure');
});

test('nested transactions are rejected before invoking the nested callback', async t => {
  const f = await fixture(t);
  let invoked = false;
  f.database.transaction(() => {
    insertUser(f.database, 'outer');
    assert.throws(() => f.database.transaction(() => { invoked = true; }), /nested/i);
    insertUser(f.database, 'outer-second');
  });
  assert.equal(invoked, false);
  assert.deepEqual(await diskRows(f, 'SELECT username FROM users ORDER BY id'), [['outer'], ['outer-second']]);
});

test('async callbacks are rejected without invoking them', async t => {
  const f = await fixture(t);
  let invoked = false;
  const before = fs.readFileSync(f.dbPath);
  assert.throws(() => f.database.transaction(async () => {
    invoked = true;
    insertUser(f.database, 'async-leak');
    await Promise.resolve();
  }), /synchronous|async/i);
  assert.equal(invoked, false);
  assert.deepEqual(fs.readFileSync(f.dbPath), before);
});

test('promise-returning callbacks roll back and cannot write in a later continuation', async t => {
  const f = await fixture(t);
  const before = fs.readFileSync(f.dbPath);
  let continuation;
  assert.throws(() => f.database.transaction(() => {
    insertUser(f.database, 'before-promise');
    continuation = Promise.resolve().then(() => insertUser(f.database, 'after-promise'));
    return continuation;
  }), /synchronous|async/i);
  await assert.rejects(continuation, /synchronous|transaction/i);
  assert.equal(f.database.queryOne('SELECT count(*) AS count FROM users').count, 0);
  assert.deepEqual(fs.readFileSync(f.dbPath), before);
});

test('standalone SQL failure rolls back rows retained by SQLite ON CONFLICT FAIL', async t => {
  const f = await fixture(t);
  const before = fs.readFileSync(f.dbPath);
  assert.throws(() => f.database.run(`
    INSERT OR FAIL INTO users (username, password, display_name) VALUES
      ('duplicate', 'fake-hash', 'First'), ('duplicate', 'fake-hash', 'Second');
  `), /UNIQUE constraint failed/);
  assert.equal(f.database.queryOne('SELECT count(*) AS count FROM users').count, 0);
  assert.deepEqual(fs.readFileSync(f.dbPath), before);
});

test('manual saves cannot export or commit a transaction in progress', async t => {
  const f = await fixture(t);
  const before = fs.readFileSync(f.dbPath);
  let invoked = false;
  assert.throws(() => f.database.transaction(() => {
    invoked = true;
    insertUser(f.database);
    f.database.saveDb();
  }), /transaction/i);
  assert.equal(invoked, true);
  assert.equal(f.database.queryOne('SELECT count(*) AS count FROM users').count, 0);
  assert.deepEqual(fs.readFileSync(f.dbPath), before);
});

test('query binding errors release the real prepared statement', async t => {
  const f = await fixture(t);
  const connection = f.database.getDb();
  const originalPrepare = connection.prepare;
  let statement;
  connection.prepare = function () {
    statement = originalPrepare.apply(this, arguments);
    return statement;
  };
  try {
    assert.throws(() => f.database.queryAll('SELECT username FROM users WHERE username = ?', [{}]));
    assert.throws(() => statement.step(), /closed/i);
  } finally {
    connection.prepare = originalPrepare;
    statement?.free();
  }
});

test('additive migration preserves independent old-schema users, projects and attachments', async t => {
  const f = await fixture(t, false);
  fs.mkdirSync(f.dataDir, { recursive: true });
  const SQL = await f.dependency('sql.js')();
  const legacy = new SQL.Database();
  try {
    legacy.run(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL, display_name TEXT NOT NULL, email TEXT, avatar TEXT,
        role TEXT DEFAULT 'user', department TEXT,
        created_at DATETIME DEFAULT (datetime('now','localtime'))
      );
      CREATE TABLE innovations (
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, summary TEXT NOT NULL,
        content TEXT NOT NULL, category TEXT NOT NULL, tags TEXT, author_id INTEGER NOT NULL,
        status TEXT DEFAULT 'draft', cover_image TEXT, likes_count INTEGER DEFAULT 0,
        views_count INTEGER DEFAULT 0, comments_count INTEGER DEFAULT 0, ai_suggestion TEXT,
        reject_reason TEXT, reviewer_id INTEGER, reviewed_at DATETIME,
        created_at DATETIME DEFAULT (datetime('now','localtime')),
        updated_at DATETIME DEFAULT (datetime('now','localtime')),
        FOREIGN KEY (author_id) REFERENCES users(id)
      );
      CREATE TABLE attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, innovation_id INTEGER NOT NULL,
        stored_name TEXT NOT NULL, original_name TEXT NOT NULL, mime_type TEXT,
        size INTEGER DEFAULT 0, created_at DATETIME DEFAULT (datetime('now','localtime')),
        FOREIGN KEY (innovation_id) REFERENCES innovations(id)
      );
      INSERT INTO users (id, username, password, display_name) VALUES (41, 'legacy-user', 'legacy-fake-hash', 'Legacy User');
      INSERT INTO innovations (id, title, summary, content, category, author_id) VALUES (73, 'Legacy project', 'Kept summary', 'Kept body', '技术创新', 41);
      INSERT INTO innovations (id, title, summary, content, category, author_id) VALUES (74, 'Legacy orphan', 'Kept orphan', 'Kept orphan body', '技术创新', 999);
      INSERT INTO attachments (id, innovation_id, stored_name, original_name, mime_type, size) VALUES (19, 73, 'legacy-file.pdf', 'Original.pdf', 'application/pdf', 321);
    `);
    fs.writeFileSync(f.dbPath, Buffer.from(legacy.export()));
  } finally {
    legacy.close();
  }
  await f.database.initDatabase();
  assert.deepEqual(f.database.queryOne('SELECT id, username, password, is_active, token_version FROM users'),
    { id: 41, username: 'legacy-user', password: 'legacy-fake-hash', is_active: 1, token_version: 0 });
  assert.deepEqual(f.database.queryAll('SELECT id, title, author_id FROM innovations ORDER BY id'), [
    { id: 73, title: 'Legacy project', author_id: 41 },
    { id: 74, title: 'Legacy orphan', author_id: 999 },
  ]);
  assert.deepEqual(f.database.queryOne('SELECT id, innovation_id, stored_name, original_name, mime_type, size FROM attachments'),
    { id: 19, innovation_id: 73, stored_name: 'legacy-file.pdf', original_name: 'Original.pdf', mime_type: 'application/pdf', size: 321 });
  f.database.run('INSERT INTO uploaded_files (stored_name, user_id, original_name, mime_type, size) VALUES (?, ?, ?, ?, ?)',
    ['new-file.pdf', 41, 'New.pdf', 'application/pdf', 456]);
  assert.throws(() => f.database.run('INSERT INTO uploaded_files (stored_name, user_id, original_name, mime_type, size) VALUES (?, ?, ?, ?, ?)',
    ['orphan-file.pdf', 999, 'Orphan.pdf', 'application/pdf', 12]), /FOREIGN KEY constraint failed/);
  f.database.run('UPDATE users SET is_active = 0, token_version = 8 WHERE id = 41');
  f.database.closeDatabase();
  await f.database.initDatabase();
  assert.deepEqual(f.database.queryOne('SELECT is_active, token_version FROM users WHERE id = 41'), { is_active: 0, token_version: 8 });
  assert.deepEqual(await diskRows(f, 'SELECT stored_name, user_id, size FROM uploaded_files'), [['new-file.pdf', 41, 456]]);
  assert.equal(f.database.queryOne('SELECT count(*) AS count FROM innovations').count, 2);
});

test('partial migration adds only the missing security column', async t => {
  const f = await fixture(t, false);
  fs.mkdirSync(f.dataDir, { recursive: true });
  const SQL = await f.dependency('sql.js')();
  const legacy = new SQL.Database();
  try {
    legacy.run(`
      CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
        display_name TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
      INSERT INTO users VALUES (7, 'disabled-legacy', 'fake-hash', 'Disabled', 0);
    `);
    fs.writeFileSync(f.dbPath, Buffer.from(legacy.export()));
  } finally {
    legacy.close();
  }
  await f.database.initDatabase();
  assert.deepEqual(f.database.queryOne('SELECT is_active, token_version FROM users WHERE id = 7'), { is_active: 0, token_version: 0 });
});

test('owned lifecycle closes cleanly and reopens the persisted database', async t => {
  const f = await fixture(t);
  const initial = f.database.getDb();
  assert.equal(await f.database.initDatabase(), initial);
  insertUser(f.database, 'survives-close');
  f.database.closeDatabase();
  assert.throws(() => f.database.queryAll('SELECT * FROM users'), /initializ|closed/i);
  assert.doesNotThrow(() => f.database.closeDatabase());
  await f.database.initDatabase();
  assert.deepEqual(f.database.queryAll('SELECT username FROM users'), [{ username: 'survives-close' }]);
});

test('project route internal failures answer generically and log details server-side', async t => {
  const f = await fixture(t);
  const previous = process.env.DATA_DIR;
  let router;
  try {
    process.env.DATA_DIR = f.dataDir;
    router = f.load('routes/innovations.js').default;
  } finally {
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
  }
  f.database.closeDatabase();
  const layer = router.stack.find(item => item.route?.path === '/' && item.route.methods.get);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const res = {
    statusCode: 200, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args);
  try { await handler({ query: {} }, res, () => {}); }
  finally { console.error = originalError; }
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, '服务器内部错误，请稍后重试');
  assert(!/closed|initializ|sqlite|database/i.test(res.body.error), 'raw internal detail must not reach the client');
  assert(logged.length > 0, 'internal detail must be logged server-side');
});
