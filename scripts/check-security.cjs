const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createFixture } = require('./test-server.cjs');

let fixture, origin, sessions;
const password = 'Fixture-password-729!';
const legacyFile = '8d43125a-3bc1-4e8c-a7fd-800db83f4f13.txt';
async function request(url, { user, body, method = 'GET', cookie } = {}) {
  const headers = {};
  if (user) headers.Authorization = `Bearer ${sessions[user].token}`;
  if (cookie) headers.Cookie = cookie;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(origin + url, { method, headers, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, data, headers: response.headers };
}
const submission = { title: 'Fixture proposal', summary: 'Test summary', content: 'Test content', category: '技术创新', status: 'draft' };
async function upload(user, filename = 'note.txt', data = 'Private test attachment', type = 'text/plain') {
  const body = new FormData();
  body.append('file', new Blob([data], { type }), filename);
  return request('/api/uploads', { user, method: 'POST', body });
}

before(async () => {
  fixture = createFixture();
  const db = fixture.database;
  await db.initDatabase();
  const hash = fixture.dependency('bcryptjs').hashSync(password, 4);
  for (const [id, username, role] of [[1, 'admin', 'admin'], [2, 'author', 'user'], [3, 'reviewer', 'reviewer'], [4, 'other', 'user'], [5, 'demoted', 'admin'], [6, 'disabled', 'user'], [7, 'changed', 'user']]) {
    db.run('INSERT INTO users (id, username, password, display_name, role, email) VALUES (?, ?, ?, ?, ?, ?)', [id, username, hash, username, role, 'private@example.invalid']);
  }
  for (const [id, status, author] of [[1, 'approved', 2], [2, 'draft', 2], [3, 'pending', 2], [4, 'rejected', 2], [5, 'draft', 4], [6, 'approved', 4]]) {
    db.run('INSERT INTO innovations (id, title, summary, content, category, author_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, `Fixture ${id}`, 'Summary', 'Private body', '技术创新', author, status]);
    db.run('INSERT INTO comments (innovation_id, user_id, content) VALUES (?, ?, ?)', [id, author, `Discussion ${id}`]);
  }
  db.run('INSERT INTO settings (key, value) VALUES (?, ?)', ['ai_enabled', 'false']);
  db.run('INSERT INTO attachments (innovation_id, stored_name, original_name, mime_type, size) VALUES (?, ?, ?, ?, ?)', [2, legacyFile, 'legacy.txt', 'text/plain', 12]);
  fs.mkdirSync(path.join(fixture.serverDir, 'data/uploads'), { recursive: true });
  fs.writeFileSync(path.join(fixture.serverDir, 'data/uploads', legacyFile), 'Legacy data!');
  if (db.closeDatabase) db.closeDatabase(); else db.getDb().close();
  origin = await fixture.start();
  sessions = {};
  for (const username of ['admin', 'author', 'reviewer', 'other', 'demoted', 'disabled', 'changed']) {
    const result = await request('/api/auth/login', { method: 'POST', body: { username, password } });
    assert.equal(result.status, 200);
    sessions[username] = { token: result.data.token, cookie: result.headers.get('set-cookie')?.split(';')[0] };
  }
});
after(async () => { await fixture?.cleanup(); });

test('anonymous listing cannot select private project states', async () => {
  for (const status of ['draft', 'pending', 'rejected']) {
    assert.equal((await request(`/api/innovations?status=${status}`)).status, 401);
  }
});
test('private listing only returns projects visible to the caller', async () => {
  const response = await request('/api/innovations?status=draft', { user: 'other' });
  assert.equal(response.status, 200);
  assert.deepEqual(response.data.data.map(row => row.id), [5]);
});
test('private details do not leak to anonymous or unrelated users', async () => {
  for (const id of [2, 3, 4]) {
    assert.equal((await request(`/api/innovations/${id}`)).status, 404);
    assert.equal((await request(`/api/innovations/${id}`, { user: 'other' })).status, 404);
  }
});
test('authors and admins can read private projects, reviewers cannot read another authors draft', async () => {
  for (const id of [2, 3, 4]) assert.equal((await request(`/api/innovations/${id}`, { user: 'author' })).status, 200);
  assert.equal((await request('/api/innovations/2', { user: 'admin' })).status, 200);
  assert.equal((await request('/api/innovations/2', { user: 'reviewer' })).status, 404);
  assert.equal((await request('/api/innovations/3', { user: 'reviewer' })).status, 200);
});
test('approved project detail remains readable without exposing author email', async () => {
  const result = await request('/api/innovations/1');
  assert.equal(result.status, 200);
  assert.equal(Object.hasOwn(result.data, 'author_email'), false);
});
test('comments follow project visibility for both reading and writing', async () => {
  assert.equal((await request('/api/comments/2')).status, 404);
  assert.equal((await request('/api/comments/2', { user: 'other', method: 'POST', body: { content: 'Unauthorized' } })).status, 404);
  assert.equal((await request('/api/comments/1')).status, 200);
});
test('likes favorites and statuses cannot bypass project visibility', async () => {
  for (const operation of ['like', 'favorite']) {
    assert.equal((await request(`/api/innovations/2/${operation}`, { user: 'other', method: 'POST' })).status, 404);
    assert.equal((await request(`/api/innovations/9999/${operation}`, { user: 'other', method: 'POST' })).status, 404);
  }
  assert.equal((await request('/api/innovations/2/like-status', { user: 'other' })).status, 404);
});
test('AI cannot read a hidden project or overwrite another authors approved analysis', async () => {
  assert.equal((await request('/api/ai/analyze/2', { user: 'other', method: 'POST' })).status, 404);
  assert.equal((await request('/api/ai/analyze/1', { user: 'other', method: 'POST' })).status, 403);
});
test('role changes take effect immediately without treating forbidden as logout', async () => {
  assert.equal((await request('/api/admin/users/5/role', { user: 'admin', method: 'PUT', body: { role: 'user' } })).status, 200);
  assert.equal((await request('/api/admin/users', { user: 'demoted' })).status, 403);
  assert.equal((await request('/api/auth/me', { user: 'demoted' })).status, 200);
});
test('invalid credentials return 401 rather than a permission-denied response', async () => {
  const response = await fetch(origin + '/api/auth/me', { headers: { Authorization: 'Bearer invalid' } });
  assert.equal(response.status, 401);
});
test('disabling an account revokes an already issued session and blocks login', async () => {
  assert.equal((await request('/api/admin/users/6/status', { user: 'admin', method: 'PUT', body: { is_active: false } })).status, 200);
  assert.equal((await request('/api/auth/me', { user: 'disabled' })).status, 401);
  assert.equal((await request('/api/auth/login', { method: 'POST', body: { username: 'disabled', password } })).status, 401);
});
test('password changes revoke every older token', async () => {
  assert.equal((await request('/api/auth/change-password', { user: 'changed', method: 'PUT', body: { old_password: password, new_password: 'Changed-password-729!' } })).status, 200);
  assert.equal((await request('/api/auth/me', { user: 'changed' })).status, 401);
});
test('the final active administrator cannot be demoted or disabled', async () => {
  assert.equal((await request('/api/admin/users/1/role', { user: 'admin', method: 'PUT', body: { role: 'user' } })).status, 409);
  assert.equal((await request('/api/admin/users/1/status', { user: 'admin', method: 'PUT', body: { is_active: false } })).status, 409);
});
test('legacy private attachments require the same permission as their project', async () => {
  assert.equal((await request(`/uploads/${legacyFile}`)).status, 404);
  assert.equal((await request(`/uploads/${legacyFile}`, { user: 'other' })).status, 404);
  assert.equal((await request(`/uploads/${legacyFile}`, { user: 'author' })).status, 200);
});
test('browser preview cookies are HttpOnly and restricted to attachment reads', async () => {
  assert(sessions.author.cookie, 'login must establish attachment-only browser authentication');
  assert.equal((await request(`/uploads/${legacyFile}`, { cookie: sessions.author.cookie })).status, 200);
  assert.equal((await request('/api/auth/me', { cookie: sessions.author.cookie })).status, 401);
  const login = await request('/api/auth/login', { method: 'POST', body: { username: 'author', password } });
  assert.match(login.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(login.headers.get('set-cookie'), /Path=\/uploads/i);
  assert.match(login.headers.get('set-cookie'), /SameSite=Strict/i);
});
test('unattached uploads are private and only their owner can remove them', async () => {
  const file = await upload('author');
  assert.equal(file.status, 200);
  const name = file.data.stored_name;
  assert.equal((await request(`/uploads/${name}`)).status, 404);
  assert.equal((await request(`/api/uploads/${name}`, { user: 'other', method: 'DELETE' })).status, 404);
  assert.equal((await request(`/uploads/${name}`, { user: 'author' })).status, 200);
  assert.equal((await request(`/api/uploads/${name}`, { user: 'author', method: 'DELETE' })).status, 200);
  assert.equal((await request(`/uploads/${name}`, { user: 'author' })).status, 404);
});
test('project attachment binding rejects another upload owner and invented names', async () => {
  const file = await upload('author');
  for (const attachment of [file.data, { stored_name: '../innovation.db', original_name: 'borrowed.txt' }]) {
    const response = await request('/api/innovations', { user: 'other', method: 'POST', body: { ...submission, attachments: [attachment] } });
    assert.equal(response.status, 400);
  }
  assert.equal((await request('/api/innovations/my', { user: 'other' })).data.length, 2, 'failed binds must not leave partial projects');
});
test('attachment metadata is server owned and associated files cannot be removed via orphan endpoint', async () => {
  const file = await upload('author');
  const created = await request('/api/innovations', { user: 'author', method: 'POST', body: { ...submission, attachments: [{ ...file.data, original_name: 'forged.html', mime_type: 'text/html', size: 999 }] } });
  assert.equal(created.status, 200);
  const detail = await request(`/api/innovations/${created.data.id}`, { user: 'author' });
  assert.equal(detail.data.attachments[0].original_name, 'note.txt');
  assert.equal(detail.data.attachments[0].mime_type, 'text/plain');
  assert.equal((await request(`/api/uploads/${file.data.stored_name}`, { user: 'author', method: 'DELETE' })).status, 409);
});
test('active markup disguised as an image is rejected', async () => {
  assert.equal((await upload('author', 'fake.png', '<svg onload="alert(1)"></svg>', 'image/png')).status, 400);
});
test('non-image attachment downloads cannot execute as HTML', async () => {
  const file = await upload('author', 'text.txt', '<script>alert(1)</script>', 'text/html');
  assert.equal(file.status, 200);
  const download = await request(`/uploads/${file.data.stored_name}`, { user: 'author' });
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
  assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
});
test('invalid pagination is rejected instead of bypassing result limits', async () => {
  for (const query of ['limit=-1', 'page=0', 'limit=999999', 'page=abc', 'status=unknown']) {
    assert.equal((await request('/api/innovations?' + query)).status, 400);
  }
});
