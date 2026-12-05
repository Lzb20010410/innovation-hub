const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createFixture } = require('./test-server.cjs');

// Only synthetic settings, data, sessions and loopback upstream traffic are used.
process.env.OPENAI_API_KEY = '';
process.env.OPENAI_BASE_URL = 'http://127.0.0.1:1/v1';
let fixture, origin, upstream, upstreamOrigin, sessions;
let behavior = 'success', calls = [], heldResponse, onHeld, consentConfiguration;
const password = 'Fixture-ai-password-729!';
const previousReport = 'Existing human-reviewed report';
const proposal = { title: 'Fixture proposal', summary: 'Synthetic summary', content: 'Synthetic process content', category: '技术创新' };
const realText = 'Test-only model recommendation: collect evidence before deciding.';

async function request(url, { user = 'author', body, method = 'GET' } = {}) {
  const headers = {};
  if (user) headers.Authorization = `Bearer ${sessions[user]}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(origin + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (response.headers.get('content-type') || '').includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, data };
}
function post(url, body = {}, user = 'author') {
  const payload = body.allowExternal === true ? { configuration: consentConfiguration, ...body } : body;
  return request('/api/ai' + url, { user, method: 'POST', body: payload });
}
async function configure(values) {
  const result = await request('/api/admin/ai-config', { user: 'admin', method: 'PUT', body: values });
  assert.equal(result.status, 200, JSON.stringify(result.data));
}
async function realConfig() {
  behavior = 'success';
  await configure({ enabled: true, apiKey: 'synthetic-test-key-not-a-secret', baseUrl: upstreamOrigin + '/v1', model: 'fixture-model' });
  consentConfiguration = (await request('/api/ai/status')).data.configuration;
}
async function report(id = 1) {
  const result = await request('/api/innovations/' + id, { user: 'admin' });
  assert.equal(result.status, 200);
  return result.data.ai_suggestion;
}
function checkMetadata(data, mode) {
  assert.equal(data.mode, mode);
  assert.equal(data.demo, mode === 'local');
  assert.equal(new Date(data.generatedAt).toISOString(), data.generatedAt);
}
function reply(res) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content: realText } }] }));
}
async function duringAnalysis(id, user, mutate, status, expectedReport = previousReport) {
  behavior = 'hold';
  const started = new Promise(resolve => { onHeld = resolve; });
  const pending = post('/analyze/' + id, { allowExternal: true }, user);
  await started;
  try { await mutate(); }
  finally { reply(heldResponse); heldResponse = undefined; behavior = 'success'; }
  const result = await pending;
  assert.equal(result.status, status, JSON.stringify(result.data));
  assert.equal(await report(id), expectedReport);
}

before(async () => {
  upstream = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ path: req.url, authorization: req.headers.authorization, body: body ? JSON.parse(body) : null });
    if (req.url === '/redirect-target') { reply(res); return; }
    if (behavior === 'hold') { heldResponse = res; onHeld(); return; }
    if (behavior === 'timeout') {
      const timer = setTimeout(() => reply(res), 16000);
      res.once('close', () => clearTimeout(timer));
      return;
    }
    if (behavior === '500') { res.writeHead(500); res.end('upstream-private-error synthetic-test-key-not-a-secret'); return; }
    if (behavior === 'non-json') { res.end('upstream-private-error'); return; }
    if (behavior === 'redirect') { res.writeHead(307, { Location: upstreamOrigin + '/redirect-target' }); res.end(); return; }
    if (behavior === 'large-body') { res.end('x'.repeat(300000)); return; }
    if (behavior === 'empty' || behavior === 'non-string' || behavior === 'long') {
      res.end(JSON.stringify({ choices: [{ message: { content: behavior === 'empty' ? '  ' : behavior === 'non-string' ? { text: 'bad' } : 'x'.repeat(20001) } }] }));
      return;
    }
    reply(res);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  upstreamOrigin = `http://127.0.0.1:${upstream.address().port}`;
  fixture = createFixture();
  const db = fixture.database;
  await db.initDatabase();
  const hash = fixture.dependency('bcryptjs').hashSync(password, 4);
  for (const [id, username, role] of [[1, 'admin', 'admin'], [2, 'author', 'user'], [3, 'reviewer', 'reviewer'], [4, 'other', 'user'], [5, 'revoked', 'user'], [6, 'demoted', 'reviewer'], [7, 'password', 'user']]) {
    db.run('INSERT INTO users (id, username, password, display_name, role) VALUES (?, ?, ?, ?, ?)', [id, username, hash, username, role]);
  }
  for (const [id, status, author] of [[1, 'draft', 2], [2, 'pending', 2], [3, 'approved', 2], [4, 'draft', 5], [5, 'approved', 2], [6, 'draft', 7], [7, 'pending', 2], [8, 'draft', 2], [9, 'draft', 2], [10, 'draft', 2], [11, 'draft', 2]]) {
    db.run('INSERT INTO innovations (id, title, summary, content, category, author_id, status, ai_suggestion) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, proposal.title, proposal.summary, proposal.content, proposal.category, author, status, previousReport]);
  }
  for (const [key, value] of Object.entries({ ai_enabled: 'false', ai_api_key: '', ai_base_url: upstreamOrigin + '/v1', ai_model: 'fixture-model' })) {
    db.run('INSERT INTO settings (key, value) VALUES (?, ?)', [key, value]);
  }
  db.closeDatabase();
  origin = await fixture.start();
  sessions = {};
  for (const username of ['admin', 'author', 'reviewer', 'other', 'revoked', 'demoted', 'password']) {
    const result = await request('/api/auth/login', { user: null, method: 'POST', body: { username, password } });
    assert.equal(result.status, 200);
    sessions[username] = result.data.token;
  }
});
after(async () => {
  await fixture?.cleanup();
  if (upstream) {
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
  }
});

test('status requires authentication and exposes only the public mode contract', async () => {
  assert.equal((await request('/api/ai/status', { user: null })).status, 401);
  for (const [values, expected] of [
    [{ enabled: false }, { enabled: false, mode: 'disabled', endpoint: null, model: 'fixture-model' }],
    [{ enabled: true, clearKey: true }, { enabled: true, mode: 'local', endpoint: null, model: 'fixture-model' }],
    [{ apiKey: 'synthetic-test-key-not-a-secret' }, { enabled: true, mode: 'real', endpoint: upstreamOrigin, model: 'fixture-model' }],
  ]) {
    await configure(values);
    const result = await request('/api/ai/status');
    assert.equal(result.status, 200);
    const { configuration, ...publicStatus } = result.data;
    assert.deepEqual(publicStatus, expected);
    if (expected.mode === 'real') assert.match(configuration, /^[a-f0-9]{64}$/);
    else assert.equal(configuration, null);
  }
});

test('disabled operations reject without overwriting an existing analysis', async () => {
  await configure({ enabled: false });
  const count = calls.length;
  for (const [url, body] of [['/analyze/1', {}], ['/ask', { question: 'Synthetic question' }], ['/suggest', proposal], ['/improve', { content: proposal.content, aspect: 'overall' }]]) {
    const result = await post(url, { ...body, allowExternal: true });
    assert.equal(result.status, 403);
    assert.equal(result.data.code, 'AI_DISABLED');
  }
  assert.equal(await report(), previousReport);
  assert.equal(calls.length, count);
});

test('local answers and stored reports disclose template provenance and generation time', async () => {
  await configure({ enabled: true, clearKey: true });
  const count = calls.length;
  for (const [url, body, field] of [['/ask', { question: 'Synthetic process question' }, 'answer'], ['/suggest', proposal, 'suggestion'], ['/improve', { content: proposal.content, aspect: 'overall' }, 'suggestion'], ['/analyze/2', {}, 'suggestion']]) {
    const result = await post(url, body);
    assert.equal(result.status, 200);
    checkMetadata(result.data, 'local');
    assert.match(result.data[field], /本地.*模板/);
    if (url === '/analyze/2') {
      assert.equal(await report(2), result.data.suggestion);
      assert(result.data.suggestion.includes(result.data.generatedAt));
      assert.doesNotMatch(result.data.suggestion, /[1-9]\s*\/\s*10/);
    }
  }
  assert.equal(calls.length, count);
});

test('configured real mode requires explicit per-request consent without contacting upstream', async () => {
  await realConfig();
  const count = calls.length;
  for (const allowExternal of [undefined, false]) {
    for (const [url, body] of [['/analyze/1', {}], ['/ask', { question: 'Synthetic question' }], ['/suggest', proposal], ['/improve', { content: proposal.content, aspect: 'overall' }]]) {
      const result = await post(url, { ...body, allowExternal });
      assert.equal(result.status, 409);
      assert.equal(result.data.code, 'AI_EXTERNAL_CONSENT_REQUIRED');
    }
  }
  assert.equal(calls.length, count);
  assert.equal(await report(), previousReport);
});

test('consent cannot be reused after the configured recipient, model or key changes', async () => {
  for (const change of [{ model: 'changed-model' }, { baseUrl: upstreamOrigin + '/different/v1' }, { apiKey: 'changed-synthetic-key' }]) {
    await realConfig();
    const configuration = (await request('/api/ai/status')).data.configuration;
    const count = calls.length;
    await configure(change);
    const result = await request('/api/ai/ask', { method: 'POST', body: { question: 'Synthetic question', allowExternal: true, configuration } });
    assert.equal(result.status, 409);
    assert.equal(result.data.code, 'AI_CONFIGURATION_CHANGED');
    assert.equal(calls.length, count);
  }
});

test('missing or invalid configuration confirmation never contacts the upstream', async () => {
  await realConfig();
  const count = calls.length;
  for (const configuration of [undefined, null, 1, '', 'wrong']) {
    const result = await request('/api/ai/ask', { method: 'POST', body: { question: 'Synthetic question', allowExternal: true, configuration } });
    assert.equal(result.status, 409);
    assert.equal(result.data.code, 'AI_CONFIGURATION_CHANGED');
  }
  assert.equal(calls.length, count);
});

test('explicit consent returns real metadata and persists provenance only on successful analysis', async () => {
  await realConfig();
  for (const [url, body, field] of [['/ask', { question: 'Synthetic question' }, 'answer'], ['/suggest', proposal, 'suggestion'], ['/improve', { content: proposal.content, aspect: 'title' }, 'suggestion'], ['/analyze/2', {}, 'suggestion']]) {
    const count = calls.length;
    const result = await post(url, { ...body, allowExternal: true });
    assert.equal(result.status, 200);
    checkMetadata(result.data, 'real');
    assert(result.data[field].includes(realText));
    assert.equal(calls.length, count + 1);
    assert.equal(calls.at(-1).path, '/v1/chat/completions');
    assert.equal(calls.at(-1).authorization, 'Bearer synthetic-test-key-not-a-secret');
    assert.equal(calls.at(-1).body.model, 'fixture-model');
    if (url === '/analyze/2') {
      assert.equal(await report(2), result.data.suggestion);
      assert.match(result.data.suggestion, /模型/);
      assert(result.data.suggestion.includes(result.data.generatedAt));
    }
  }
});

for (const failure of ['500', 'non-json', 'empty', 'non-string', 'long', 'large-body', 'redirect']) {
  test(`upstream ${failure} returns generic 502 without fallback or report overwrite`, async () => {
    await realConfig();
    behavior = failure;
    const count = calls.length;
    const result = await post('/analyze/1', { allowExternal: true });
    assert.equal(result.status, 502);
    assert.equal(result.data.code, 'AI_UPSTREAM_ERROR');
    assert.equal(Object.hasOwn(result.data, 'suggestion'), false);
    assert.doesNotMatch(JSON.stringify(result.data), /upstream-private-error|synthetic-test-key/);
    assert.equal(await report(), previousReport);
    assert.equal(calls.length, count + 1, 'must not follow redirects or retry');
  });
}

test('upstream timeout returns 504 within a bounded deadline and preserves report', { timeout: 20000 }, async () => {
  await realConfig();
  behavior = 'timeout';
  const started = Date.now();
  const result = await post('/analyze/1', { allowExternal: true });
  assert.equal(result.status, 504);
  assert.equal(result.data.code, 'AI_TIMEOUT');
  assert(Date.now() - started < 17000);
  assert.equal(await report(), previousReport);
});

test('unknown and unrelated projects are blocked before outbound traffic', async () => {
  await realConfig();
  const count = calls.length;
  for (const [id, user, status] of [[9999, 'author', 404], [1, 'other', 404], [1, 'reviewer', 404], [3, 'other', 403]]) {
    assert.equal((await post('/analyze/' + id, { allowExternal: true }, user)).status, status);
  }
  assert.equal(calls.length, count);
});

test('all POST boundaries reject wrong types, empty strings, invalid aspects and oversized fields', async () => {
  await realConfig();
  const count = calls.length;
  const invalid = [
    ['/ask', {}], ['/ask', { question: 123 }], ['/ask', { question: [] }], ['/ask', { question: '  ' }], ['/ask', { question: 'x'.repeat(4001) }],
    ['/suggest', { ...proposal, title: 1 }], ['/suggest', { ...proposal, title: 'x'.repeat(201) }], ['/suggest', { ...proposal, summary: 'x'.repeat(1001) }], ['/suggest', { ...proposal, content: 'x'.repeat(50001) }], ['/suggest', { ...proposal, category: 'x'.repeat(101) }], ['/suggest', { ...proposal, summary: null }],
    ['/improve', { content: {}, aspect: 'title' }], ['/improve', { content: ' ' , aspect: 'title' }], ['/improve', { content: 'x'.repeat(50001), aspect: 'title' }], ['/improve', { content: 'text', aspect: 1 }], ['/improve', { content: 'text', aspect: 'unknown' }],
    ['/analyze/0', {}], ['/analyze/abc', {}], ['/analyze/9007199254740992', {}],
  ];
  for (const [url, body] of invalid) {
    assert.equal((await post(url, { ...body, allowExternal: true })).status, 400, url + ' ' + JSON.stringify(body).slice(0, 120));
  }
  for (const [url, body] of [['/ask', { question: 'text' }], ['/suggest', proposal], ['/improve', { content: 'text', aspect: 'overall' }], ['/analyze/1', {}]]) {
    for (const allowExternal of ['true', 1, null]) assert.equal((await post(url, { ...body, allowExternal })).status, 400);
    assert.equal((await post(url, [])).status, 400);
  }
  assert.equal(calls.length, count);
});

for (const [index, field] of ['title', 'summary', 'content', 'category'].entries()) {
  test(`analysis rejects stale ${field} after awaiting the upstream`, async () => {
    await realConfig();
    await duringAnalysis(8 + index, 'author', async () => {
      const current = await request('/api/innovations/' + (8 + index));
      assert.equal((await request('/api/innovations/' + (8 + index), { method: 'PUT', body: { ...proposal, revision: current.data.revision, tags: '', cover_image: '', [field]: 'Changed synthetic value' } })).status, 200);
    }, 409, null);
  });
}

test('analysis revalidates active session after awaiting the upstream', async () => {
  await realConfig();
  await duringAnalysis(4, 'revoked', async () => {
    assert.equal((await request('/api/admin/users/5/status', { user: 'admin', method: 'PUT', body: { is_active: false } })).status, 200);
  }, 401);
});

test('analysis revalidates token version after awaiting the upstream', async () => {
  await realConfig();
  await duringAnalysis(6, 'password', async () => {
    assert.equal((await request('/api/auth/change-password', { user: 'password', method: 'PUT', body: { old_password: password, new_password: 'Changed-ai-password-729!' } })).status, 200);
  }, 401);
});

test('analysis revalidates role privilege even if the project remains public', async () => {
  await realConfig();
  await duringAnalysis(5, 'demoted', async () => {
    assert.equal((await request('/api/admin/users/6/role', { user: 'admin', method: 'PUT', body: { role: 'user' } })).status, 200);
  }, 403);
});

test('analysis revalidates project visibility after losing reviewer access', async () => {
  await realConfig();
  await duringAnalysis(7, 'reviewer', async () => {
    assert.equal((await request('/api/admin/users/3/role', { user: 'admin', method: 'PUT', body: { role: 'user' } })).status, 200);
  }, 404);
});

test('settings validation happens before any writes and normalizes safe inputs', async () => {
  const isolated = createFixture();
  try {
    await isolated.database.initDatabase();
    const { saveAIConfig, getAIConfig } = isolated.load('utils/aiSettings.js');
    saveAIConfig({ enabled: false, apiKey: '  your-openai-api-key-here  ', baseUrl: '  http://127.0.0.1:1/v1/  ', model: '  fixture-model  ' });
    assert.deepEqual(getAIConfig(), { enabled: false, apiKey: 'your-openai-api-key-here', baseUrl: 'http://127.0.0.1:1/v1', model: 'fixture-model', hasValidKey: false, isRealAI: false });
    const before = getAIConfig();
    for (const input of [null, [], { enabled: 'false' }, { apiKey: 3 }, { model: {} }, { model: ' ' }, { model: 'x'.repeat(201) }, { apiKey: 'bad\nheader' }, { baseUrl: 'not-a-url' }, { baseUrl: 'file:///tmp' }, { baseUrl: 'https://user:pass@example.invalid/v1' }, { baseUrl: 'https://example.invalid/v1?key=secret' }, { baseUrl: 'https://example.invalid/#fragment' }]) {
      assert.throws(() => saveAIConfig(input && !Array.isArray(input) ? { enabled: true, ...input } : input));
      assert.deepEqual(getAIConfig(), before, 'invalid input must not partially change settings');
    }
    saveAIConfig({ apiKey: '  ' });
    assert.equal(getAIConfig().hasValidKey, false);
    assert.equal(getAIConfig().enabled, false, 'clearing key must not enable AI');
  } finally { await isolated.cleanup(); }
});

test('settings updates roll back all fields on a database write failure', async () => {
  const isolated = createFixture();
  try {
    const db = isolated.database;
    await db.initDatabase();
    const { saveAIConfig, getAIConfig } = isolated.load('utils/aiSettings.js');
    saveAIConfig({ enabled: false, apiKey: '', baseUrl: 'http://127.0.0.1:1/v1', model: 'original-model' });
    const before = getAIConfig();
    db.run("CREATE TRIGGER fail_ai_model BEFORE INSERT ON settings WHEN NEW.key = 'ai_model' BEGIN SELECT RAISE(ABORT, 'synthetic write failure'); END");
    assert.throws(() => saveAIConfig({ enabled: true, apiKey: 'synthetic-key', baseUrl: 'http://127.0.0.1:2/v1', model: 'changed-model' }));
    assert.deepEqual(getAIConfig(), before);
  } finally { await isolated.cleanup(); }
});
