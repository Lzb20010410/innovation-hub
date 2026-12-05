const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createFixture } = require('./test-server.cjs');

// Temporary database, synthetic accounts and loopback-only provider. No real .env/data.
process.env.OPENAI_API_KEY = '';
process.env.OPENAI_BASE_URL = 'http://127.0.0.1:1/v1';
let fixture, origin, upstream, upstreamOrigin, behavior = 'success';
const tokens = {}, calls = [];
const password = 'Admin-fixture-password-729!';
const row = (title, extra = {}) => ({ 标题: title, 摘要: '  Literal summary\n', 详细内容: '=SUM(1,2)\n**literal**  ', ...extra });
async function request(url, method = 'GET', body, user = 'admin') {
  const response = await fetch(origin + '/api' + url, {
    method, headers: { 'Content-Type': 'application/json', ...(tokens[user] ? { Authorization: `Bearer ${tokens[user]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer());
  return { status: response.status, data };
}
const sendImport = body => request('/admin/import', 'POST', body);
const projects = async () => (await request('/admin/innovations')).data;
const configure = body => request('/admin/ai-config', 'PUT', body);
before(async () => {
  upstream = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    calls.push({ path: req.url, body: JSON.parse(body) });
    if (behavior === 'redirect') { res.writeHead(307, { Location: upstreamOrigin + '/redirect-target' }); res.end(); return; }
    if (behavior === 'timeout') { const timer = setTimeout(() => res.end('{}'), 16000); res.once('close', () => clearTimeout(timer)); return; }
    if (behavior === 'large') { res.end('x'.repeat(300000)); return; }
    if (behavior === 'invalid') { res.end(JSON.stringify({ private: 'upstream-sensitive-detail' })); return; }
    res.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  upstreamOrigin = `http://127.0.0.1:${upstream.address().port}`;
  fixture = createFixture();
  await fixture.database.initDatabase();
  const db = fixture.database;
  const hash = fixture.dependency('bcryptjs').hashSync(password, 4);
  for (const [id, name, role] of [[1, 'admin', 'admin'], [2, 'member', 'user'], [3, 'reviewer', 'reviewer']]) {
    db.run('INSERT INTO users (id, username, password, display_name, role) VALUES (?, ?, ?, ?, ?)', [id, name, hash, name, role]);
  }
  db.run(`INSERT INTO innovations (title, summary, content, category, author_id, status, source_type, competition_year, competition_name, award, team_members, project_department, implementation_status, outcomes)
    VALUES (?, ?, ?, '其他', 2, 'approved', 'competition', 2021, '历史比赛', '原始奖项', '实际团队', '历史部门', 'implemented', ?)`,
  ['Archive literal', row('').摘要, row('')['详细内容'], '+Literal outcome\n  no fabricated result']);
  // Force the second insert to fail after the first one succeeds, proving rollback.
  db.run("CREATE TRIGGER fixture_import_failure BEFORE INSERT ON innovations WHEN NEW.title = 'Rollback trigger' BEGIN SELECT RAISE(ABORT, 'fixture-private-db-error'); END");
  db.run("INSERT INTO settings (key, value) VALUES ('ai_api_key', '')");
  db.closeDatabase();
  origin = await fixture.start();
  for (const username of ['admin', 'member', 'reviewer']) {
    const login = await request('/auth/login', 'POST', { username, password }, '');
    assert.equal(login.status, 200);
    tokens[username] = login.data.token;
  }
});
after(async () => {
  await fixture?.cleanup();
  if (upstream) { upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); }
});

test('import requires valid shape, bounded rows and explicit preview or confirmation', async () => {
  for (const body of [null, [], {}, { data: [] , preview: true }, { data: 'bad', preview: true }, { data: Array.from({ length: 201 }, (_, i) => row(`too many ${i}`)), preview: true }, { data: [row('No confirmation')] }, { data: [row('String flag')], confirm: 'true' }]) {
    assert.equal((await sendImport(body)).status, 400);
  }
});
test('preview performs no writes and reports per-row errors rather than skipping', async () => {
  const before = await projects();
  const result = await sendImport({ data: [row('Preview only'), row('Missing content', { 详细内容: '' })], preview: true });
  assert.equal(result.status, 200);
  assert.equal(result.data.valid, false);
  assert.equal(result.data.rows.length, 2);
  assert(result.data.errors.some(error => error.row === 3 && error.field === '详细内容'));
  assert.deepEqual(await projects(), before);
});
test('invalid commit rejects every row and leaves projects unchanged', async () => {
  const before = await projects();
  const result = await sendImport({ data: [row('Valid but not inserted'), row('Bad year', { 来源: '创新大赛', 比赛年份: 1899 })], confirm: true });
  assert.equal(result.status, 400);
  assert(result.data.errors.length);
  assert.deepEqual(await projects(), before);
});
test('all scalar fields and lengths are validated without coercing objects or booleans', async () => {
  for (const extra of [{ 标题: {} }, { 摘要: true }, { 详细内容: 'x'.repeat(50001) }, { 分类: 'x'.repeat(101) }, { 标签: 'x'.repeat(501) }, { 来源: 'unknown' }, { 实施状态: 'unknown' }, { 比赛年份: 2020.5 }, { 比赛年份: true }, { 来源: 'competition' }, { 比赛名称: 'x'.repeat(101) }, { 奖项: 'x'.repeat(101) }, { 团队成员: 'x'.repeat(501) }, { 项目部门: 'x'.repeat(101) }, { 实际成效: 'x'.repeat(5001) }]) {
    const result = await sendImport({ data: [row('Invalid fields', extra)], preview: true });
    assert.equal(result.status, 200);
    assert.equal(result.data.valid, false, JSON.stringify(extra).slice(0, 100));
    assert(result.data.errors.length);
  }
});
test('normalized title and year detect file and database duplicates', async () => {
  for (const data of [[row(' ＡＢＣ  title '), row('abc title')], [row(' archive LITERAL ', { 比赛年份: 2021 })]]) {
    const result = await sendImport({ data, confirm: true });
    assert.equal(result.status, 400);
    assert(result.data.errors.some(error => error.field === '标题'));
  }
});
test('commit revalidates fresh, preserves historical credit, and creates pending revision and imported history', async () => {
  const data = [row('Historical import', { 来源: '创新大赛', 比赛年份: '2022', 比赛名称: '原比赛', 奖项: '原奖项', 团队成员: '实际作者甲', 项目部门: '历史部门', 实施状态: '已落地', 实际成效: '  仅原文成效\n' }), row('Unknown archive fields')];
  const preview = await sendImport({ data, preview: true });
  assert.equal(preview.data.valid, true);
  assert.equal(preview.data.rows[0].competition_year, 2022);
  const result = await sendImport({ data, confirm: true });
  assert.equal(result.status, 200);
  assert.equal(result.data.count, 2);
  const imported = (await projects()).find(project => project.title === data[0].标题);
  assert.equal(imported.status, 'pending');
  assert.equal(imported.revision, 1);
  assert.equal(imported.author_id, 1);
  assert.equal(imported.team_members, '实际作者甲');
  assert.equal(imported.project_department, '历史部门');
  assert.equal(imported.summary, data[0].摘要);
  assert.equal(imported.content, data[0].详细内容);
  assert.equal(imported.outcomes, data[0].实际成效);
  const unknown = (await projects()).find(project => project.title === 'Unknown archive fields');
  assert.equal(unknown.source_type, null);
  assert.equal(unknown.implementation_status, null);
  const detail = (await request(`/innovations/${imported.id}`)).data;
  assert.deepEqual(detail.history.map(event => [event.action, event.to_status, event.actor_id]), [['imported', 'pending', 1]]);
  const notifications = (await request('/admin/notifications', 'GET', undefined, 'reviewer')).data.notifications;
  assert(notifications.some(notification => notification.related_id === imported.id));
  assert.equal((await request(`/innovations/${imported.id}/review`, 'POST', { action: 'approve', revision: 1 })).status, 403);
  const again = await sendImport({ data, confirm: true });
  assert.equal(again.status, 400);
  assert(again.data.errors.length);
});
test('database failure rolls back imported rows, events and notifications', async () => {
  const before = await projects();
  const notices = (await request('/admin/notifications', 'GET', undefined, 'reviewer')).data;
  const result = await sendImport({ data: [row('Rollback first'), row('Rollback trigger')], confirm: true });
  assert.equal(result.status, 500);
  assert(!JSON.stringify(result.data).includes('fixture-private'));
  assert.deepEqual(await projects(), before);
  assert.deepEqual((await request('/admin/notifications', 'GET', undefined, 'reviewer')).data, notices);
});
test('archive export uses literal text cells, includes import schema and roundtrips descriptions', async () => {
  const result = await request('/admin/export?status=approved');
  assert.equal(result.status, 200);
  const XLSX = fixture.dependency('xlsx');
  const wb = XLSX.read(result.data, { type: 'buffer', cellFormula: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  for (const [address, cell] of Object.entries(ws)) {
    if (address.startsWith('!')) continue;
    assert.equal(cell.t, 's');
    assert.equal(cell.f, undefined);
  }
  const data = XLSX.utils.sheet_to_json(ws, { defval: '' });
  const archive = data.find(item => item.标题 === 'Archive literal');
  assert.equal(archive.来源, 'competition');
  assert.equal(archive.比赛年份, '2021');
  assert.equal(archive.团队成员, '实际团队');
  assert.equal(archive.项目部门, '历史部门');
  assert.equal(archive.详细内容, row('').详细内容);
  assert.equal(archive.摘要, row('').摘要);
  assert.equal(archive.实际成效, '+Literal outcome\n  no fabricated result');
  const preview = await sendImport({ data: [{ ...archive, 标题: 'Roundtrip copy' }], preview: true });
  assert.equal(preview.data.valid, true);
  assert.equal(preview.data.rows[0].content, archive.详细内容);
});
test('user projection includes active status and creation rejects malformed fields', async () => {
  assert.equal((await request('/admin/users')).data[0].is_active, 1);
  for (const body of [{ username: {}, display_name: 'Test', password }, { username: 'blank', display_name: ' ', password }, { username: 'badpassword', display_name: 'Test', password: {} }, { username: 'badmail', display_name: 'Test', password, email: 'invalid' }]) {
    assert.equal((await request('/admin/users', 'POST', body)).status, 400);
  }
});
test('password reset validates input, returns 404, and revokes existing sessions without echoing password', async () => {
  for (const value of [null, {}, 123, '', 'short', 'x'.repeat(73)]) assert.equal((await request('/admin/users/2/password', 'PUT', { password: value })).status, 400);
  assert.equal((await request('/admin/users/99999/password', 'PUT', { password })).status, 404);
  assert.equal((await request('/admin/users/2/password', 'PUT', { password }, 'reviewer')).status, 403);
  const next = 'New-fixture-password-729!';
  const result = await request('/admin/users/2/password', 'PUT', { password: next });
  assert.equal(result.status, 200);
  assert(!JSON.stringify(result.data).includes(next));
  assert.equal((await request('/auth/me', 'GET', undefined, 'member')).status, 401);
  assert.equal((await request('/auth/login', 'POST', { username: 'member', password }, '')).status, 401);
  assert.equal((await request('/auth/login', 'POST', { username: 'member', password: next }, '')).status, 200);
});
test('last active administrator cannot be disabled or demoted', async () => {
  assert.equal((await request('/admin/users/1/status', 'PUT', { is_active: false })).status, 409);
  assert.equal((await request('/admin/users/1/role', 'PUT', { role: 'user' })).status, 409);
  assert.equal((await request('/admin/users/2/status', 'PUT', { is_active: false })).status, 200);
  assert.equal((await request('/admin/users/2/status', 'PUT', { is_active: true })).status, 200);
});
test('AI config rejects malformed fields atomically with sanitized 400 errors', async () => {
  assert.equal((await configure({ enabled: true, baseUrl: upstreamOrigin + '/v1', model: 'fixture', apiKey: 'synthetic-not-real-key' })).status, 200);
  const before = (await request('/admin/ai-config')).data;
  for (const body of [{ enabled: 'false' }, { clearKey: 'true' }, { apiKey: {} }, { model: false }, { baseUrl: 42 }, { enabled: false, baseUrl: 'https://user:pass@example.test/v1' }, { baseUrl: 'https://example.test/?secret=unsafe' }, { model: 'bad\nmodel' }]) {
    const result = await configure(body);
    assert.equal(result.status, 400);
    assert(!JSON.stringify(result.data).includes('unsafe'));
    assert.deepEqual((await request('/admin/ai-config')).data, before);
  }
});
test('AI test validates bounded response content, refuses redirects, and sends ping only', async () => {
  await configure({ enabled: true, baseUrl: upstreamOrigin + '/v1', model: 'fixture', apiKey: 'synthetic-not-real-key' });
  for (const mode of ['invalid', 'large', 'redirect', 'success']) {
    behavior = mode;
    const before = calls.length;
    const result = await request('/admin/ai-config/test', 'POST', { companyText: 'Must never leave the app' });
    assert.equal(result.data.ok, mode === 'success');
    assert.equal(calls.length, before + 1);
    assert.deepEqual(calls.at(-1).body.messages, [{ role: 'user', content: 'ping' }]);
    assert(!JSON.stringify(result.data).includes('upstream-sensitive-detail'));
    assert(!result.data.message.includes('模型 fixture 可用'));
  }
});
test('AI test deadline covers stalled provider bodies', { timeout: 20000 }, async () => {
  behavior = 'timeout';
  const result = await request('/admin/ai-config/test', 'POST');
  assert.equal(result.data.ok, false);
});
