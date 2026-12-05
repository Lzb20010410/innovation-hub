const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { createFixture } = require('./test-server.cjs');

const password = 'Fixture-password-729!';
let fixture, origin;
const sessions = {};
async function request(url, { method = 'GET', body, token, cookie, base = origin } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + url, {
    method, headers, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, data, cookie: response.headers.get('set-cookie') };
}
async function login(username, value = password) {
  const result = await request('/api/auth/login', { method: 'POST', body: { username, password: value } });
  assert.equal(result.status, 200);
  assert.match(result.cookie, /HttpOnly/i);
  assert.match(result.cookie, /Path=\/uploads/i);
  assert.match(result.cookie, /SameSite=Strict/i);
  return { token: result.data.token, cookie: result.cookie.split(';')[0] };
}
const profile = (body) => request('/api/auth/profile', { method: 'PUT', token: sessions.profile.token, body });
const me = () => request('/api/auth/me', { token: sessions.profile.token });

before(async () => {
  fixture = createFixture();
  const db = fixture.database;
  await db.initDatabase();
  const hash = fixture.dependency('bcryptjs').hashSync(password, 4);
  for (const username of ['profile', 'password', 'logout']) {
    db.run('INSERT INTO users (username, password, display_name, email, department) VALUES (?, ?, ?, ?, ?)',
      [username, hash, 'Original name', 'original@example.invalid', 'Original department']);
  }
  db.closeDatabase();
  origin = await fixture.start();
  for (const username of ['profile', 'password', 'logout']) sessions[username] = await login(username);
});
after(async () => { await fixture?.cleanup(); });

test('partial profile updates preserve omitted fields; blank optional fields clear to null', async () => {
  const changed = await profile({ display_name: 'Updated name' });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.display_name, 'Updated name');
  assert.equal(changed.data.email, 'original@example.invalid');
  assert.equal(changed.data.department, 'Original department');
  const cleared = await profile({ email: '', department: '   ' });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.display_name, 'Updated name');
  assert.equal(cleared.data.email, null);
  assert.equal(cleared.data.department, null);
  assert.equal((await me()).data.email, null);
  assert.equal((await profile({})).status, 200);
});

test('invalid profile values return 400 atomically, without changing any fields', async () => {
  for (const body of [
    { display_name: null }, { display_name: 17 }, { display_name: {} }, { display_name: [] },
    { display_name: '' }, { display_name: '   ' }, { display_name: 'x'.repeat(101) },
    { email: null }, { email: 1 }, { email: [] }, { email: {} }, { email: false },
    { email: 'bad-address' }, { email: 'a b@example.invalid' }, { email: 'x'.repeat(243) + '@example.com' },
    { department: null }, { department: false }, { department: [] }, { department: {} }, { department: 'x'.repeat(101) },
  ]) {
    const before = (await me()).data;
    const result = await profile({ display_name: 'Must not partially save', ...body });
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(typeof result.data.error, 'string');
    assert.deepEqual((await me()).data, before);
  }
  assert.equal((await profile([])).status, 400);
});

test('profile accepts exact length boundaries and trims surrounding whitespace', async () => {
  const result = await profile({ display_name: 'x'.repeat(100), email: 'a'.repeat(242) + '@example.com', department: 'y'.repeat(100) });
  assert.equal(result.status, 200);
  assert.equal(result.data.email.length, 254);
  const trimmed = await profile({ display_name: '  Trimmed  ', email: '  person@example.invalid  ', department: '  Team  ' });
  assert.equal(trimmed.status, 200);
  assert.equal(trimmed.data.display_name, 'Trimmed');
  assert.equal(trimmed.data.email, 'person@example.invalid');
  assert.equal(trimmed.data.department, 'Team');
});

test('profile cannot change identity, privileges, session version or avatar', async () => {
  const before = (await me()).data;
  const result = await profile({ display_name: 'Safe name', id: 999, username: 'admin', role: 'admin', is_active: 0, token_version: 99, avatar: 'https://external.invalid/tracker.svg' });
  assert.equal(result.status, 200);
  assert.equal(result.data.id, before.id);
  assert.equal(result.data.username, 'profile');
  assert.equal(result.data.role, 'user');
  assert.equal(result.data.avatar, before.avatar);
  assert.equal(Object.hasOwn(result.data, 'password'), false);
  assert.equal(Object.hasOwn(result.data, 'token_version'), false);
  const markup = await profile({ avatar: 'data:image/svg+xml,<svg onload="alert(1)" />' });
  assert.equal(markup.status, 200);
  assert.equal(markup.data.avatar, before.avatar);
  assert.equal((await me()).status, 200);
  assert.equal((await request('/api/admin/users', { token: sessions.profile.token })).status, 403);
});

test('login rejects invalid types and oversized credentials before authentication', async () => {
  for (const body of [
    { username: 12, password }, { username: [], password }, { username: '', password },
    { username: 'x'.repeat(51), password }, { username: 'profile', password: {} },
    { username: 'profile', password: '' }, { username: 'profile', password: 'x'.repeat(73) },
  ]) assert.equal((await request('/api/auth/login', { method: 'POST', body })).status, 400);
});

async function privateUpload(session) {
  const body = new FormData();
  body.append('file', new Blob(['Private attachment fixture'], { type: 'text/plain' }), 'account.txt');
  const uploaded = await request('/api/uploads', { method: 'POST', body, token: session.token });
  assert.equal(uploaded.status, 200);
  const url = `/uploads/${uploaded.data.stored_name}`;
  assert.equal((await request(url, { cookie: session.cookie })).status, 200);
  return url;
}
function assertClearedCookie(cookie) {
  assert.match(cookie, /^attachment_session=;/);
  assert.match(cookie, /Expires=Thu, 01 Jan 1970/i);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Path=\/uploads/i);
}

test('password mismatch and malformed values leave the existing session valid', async () => {
  for (const body of [
    { old_password: 'incorrect', new_password: 'Changed-password-729!' },
    { old_password: {}, new_password: 'Changed-password-729!' },
    { old_password: password, new_password: {} },
    { old_password: password, new_password: 'short' },
    { old_password: password, new_password: 'x'.repeat(73) },
  ]) {
    const result = await request('/api/auth/change-password', { method: 'PUT', token: sessions.password.token, body });
    assert.equal(result.status, 400);
    assert.equal(result.cookie, null);
    assert.equal((await request('/api/auth/me', { token: sessions.password.token })).status, 200);
  }
});

test('password success revokes all old tokens and attachment cookies, then permits new-password login', async () => {
  const second = await login('password');
  const file = await privateUpload(sessions.password);
  const result = await request('/api/auth/change-password', { method: 'PUT', token: sessions.password.token, body: { old_password: password, new_password: 'Changed-password-729!' } });
  assert.equal(result.status, 200);
  assertClearedCookie(result.cookie);
  for (const session of [sessions.password, second]) {
    assert.equal((await request('/api/auth/me', { token: session.token })).status, 401);
    assert.equal((await request(file, { cookie: session.cookie })).status, 404);
  }
  assert.equal((await request('/api/auth/login', { method: 'POST', body: { username: 'password', password } })).status, 401);
  const fresh = await login('password', 'Changed-password-729!');
  assert.equal((await request('/api/auth/me', { token: fresh.token })).status, 200);
  assert.equal((await request(file, { cookie: fresh.cookie })).status, 200);
});

test('logout revokes bearer tokens and attachment cookies without preventing a fresh login', async () => {
  const file = await privateUpload(sessions.logout);
  const result = await request('/api/auth/logout', { method: 'POST', token: sessions.logout.token });
  assert.equal(result.status, 200);
  assertClearedCookie(result.cookie);
  assert.equal((await request('/api/auth/me', { token: sessions.logout.token })).status, 401);
  assert.equal((await request(file, { cookie: sessions.logout.cookie })).status, 404);
  const fresh = await login('logout');
  assert.equal((await request(file, { cookie: fresh.cookie })).status, 200);
});

describe('registration boundary on an isolated HTTP router', () => {
  let isolated, server, base;
  before(async () => {
    isolated = createFixture();
    await isolated.database.initDatabase();
    const config = isolated.load('config.js').config;
    config.allowRegistration = true;
    config.minPasswordLength = 8;
    config.jwtSecret = 'account-registration-isolated-fixture';
    const express = isolated.dependency('express');
    const app = express();
    app.use(express.json());
    app.use('/api/auth', isolated.load('routes/auth.js').default);
    server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await isolated?.cleanup();
  });
  test('invalid registration values are rejected before any account is created', async () => {
    for (const invalid of [
      { username: {} }, { username: 'ab' }, { username: 'bad name!' }, { username: 'x'.repeat(51) },
      { display_name: [] }, { email: false }, { department: {} }, { password: {} },
    ]) {
      const response = await request('/api/auth/register', { base, method: 'POST', body: { username: 'valid.name-1', display_name: 'Valid name', password, ...invalid } });
      assert.equal(response.status, 400);
      assert.equal(isolated.database.queryOne('SELECT COUNT(*) AS count FROM users').count, 0);
    }
  });
  test('valid registration normalizes profile fields and never accepts role injection', async () => {
    const response = await request('/api/auth/register', { base, method: 'POST', body: {
      username: 'valid.name-1', password, display_name: '  Valid name  ', email: ' ', department: '', role: 'admin',
    } });
    assert.equal(response.status, 200);
    assert.equal(response.data.user.role, 'user');
    assert.equal(response.data.user.display_name, 'Valid name');
    assert.equal(response.data.user.email, null);
    assert.equal(response.data.user.department, null);
    assert.match(response.cookie, /HttpOnly/i);
    assert.equal((await request('/api/auth/me', { base, token: response.data.token })).status, 200);
    const duplicate = await request('/api/auth/register', { base, method: 'POST', body: { username: 'valid.name-1', password, display_name: 'Another' } });
    assert.equal(duplicate.status, 400);
    assert.doesNotMatch(duplicate.data.error, /SQL|constraint|users\./i);
  });
});
