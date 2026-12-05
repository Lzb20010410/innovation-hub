const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createFixture } = require('./test-server.cjs');
let fixture, origin;
const tokens = {};
const proposal = { title: 'Workflow fixture', summary: 'A real test summary', content: 'A real test body', category: '技术创新' };
async function api(url, user = 'author', method = 'GET', body) {
  const response = await fetch(origin + '/api' + url, { method, headers: { ...(tokens[user] ? { Authorization: `Bearer ${tokens[user]}` } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, data: await response.json() };
}
async function create(data = {}) {
  const result = await api('/innovations', 'author', 'POST', { ...proposal, status: 'draft', ...data });
  assert.equal(result.status, 200);
  return (await api(`/innovations/${result.data.id}`)).data;
}
before(async () => {
  fixture = createFixture();
  await fixture.database.initDatabase();
  const hash = fixture.dependency('bcryptjs').hashSync('Workflow-password-729!', 4);
  for (const [id, name, role] of [[1, 'admin', 'admin'], [2, 'author', 'user'], [3, 'reviewer', 'reviewer']]) {
    fixture.database.run('INSERT INTO users (id, username, password, display_name, role) VALUES (?, ?, ?, ?, ?)', [id, name, hash, name, role]);
  }
  fixture.database.closeDatabase();
  origin = await fixture.start();
  for (const username of ['admin', 'author', 'reviewer']) {
    const login = await api('/auth/login', '', 'POST', { username, password: 'Workflow-password-729!' });
    assert.equal(login.status, 200);
    tokens[username] = login.data.token;
  }
});
after(async () => { await fixture?.cleanup(); });

test('a title-only draft can be saved but cannot be submitted incomplete', async () => {
  const draft = await api('/innovations', 'author', 'POST', { title: 'Early idea', status: 'draft' });
  assert.equal(draft.status, 200);
  const detail = (await api(`/innovations/${draft.data.id}`)).data;
  assert.equal(detail.status, 'draft');
  assert.equal((await api(`/innovations/${detail.id}`, 'author', 'PUT', { status: 'pending', revision: detail.revision })).status, 400);
});
test('draft submit reject resubmit approve preserves a truthful event history', async () => {
  let project = await create();
  assert.equal(project.revision, 1);
  assert.equal((await api(`/innovations/${project.id}`, 'author', 'PUT', { status: 'pending', revision: project.revision })).status, 200);
  project = (await api(`/innovations/${project.id}`)).data;
  assert.equal(project.status, 'pending');
  assert.equal((await api(`/innovations/${project.id}/review`, 'reviewer', 'POST', { action: 'reject', reject_reason: 'Add implementation evidence', revision: project.revision })).status, 200);
  project = (await api(`/innovations/${project.id}`)).data;
  assert.equal(project.status, 'rejected');
  assert.equal(project.reject_reason, 'Add implementation evidence');
  assert.equal((await api(`/innovations/${project.id}`, 'author', 'PUT', { content: 'Added evidence', status: 'pending', revision: project.revision })).status, 200);
  project = (await api(`/innovations/${project.id}`)).data;
  assert.equal((await api(`/innovations/${project.id}/review`, 'admin', 'POST', { action: 'approve', revision: project.revision })).status, 200);
  project = (await api(`/innovations/${project.id}`, '')).data;
  assert.equal(project.status, 'approved');
  assert.equal(project.reject_reason, null);
  const history = (await api(`/innovations/${project.id}`)).data.history;
  assert.deepEqual(history.map(event => event.to_status), ['draft', 'pending', 'rejected', 'pending', 'approved']);
  assert.equal(history[2].reason, 'Add implementation evidence');
});
test('approved edits leave the public catalog and must be reviewed again', async () => {
  let project = await create({ status: 'pending' });
  assert.equal((await api(`/innovations/${project.id}/review`, 'admin', 'POST', { action: 'approve', revision: project.revision })).status, 200);
  project = (await api(`/innovations/${project.id}`)).data;
  assert.equal((await api(`/innovations/${project.id}`, 'author', 'PUT', { title: 'Revised project', status: 'pending', revision: project.revision })).status, 200);
  assert.equal((await api(`/innovations/${project.id}`, '')).status, 404);
  const revised = (await api(`/innovations/${project.id}`)).data;
  assert.equal(revised.status, 'pending');
  assert.equal(revised.reviewed_at, null);
});
test('stale editors and reviewers cannot overwrite a newer revision', async () => {
  const project = await create({ status: 'pending' });
  assert.equal((await api(`/innovations/${project.id}`, 'author', 'PUT', { title: 'Newer revision', status: 'pending', revision: project.revision })).status, 200);
  assert.equal((await api(`/innovations/${project.id}`, 'author', 'PUT', { title: 'Stale revision', status: 'draft', revision: project.revision })).status, 409);
  assert.equal((await api(`/innovations/${project.id}/review`, 'reviewer', 'POST', { action: 'approve', revision: project.revision })).status, 409);
  assert.equal((await api(`/innovations/${project.id}`)).data.title, 'Newer revision');
});
test('invalid and repeated review transitions cannot report success', async () => {
  const draft = await create();
  assert.equal((await api(`/innovations/${draft.id}/review`, 'admin', 'POST', { action: 'unknown', revision: draft.revision })).status, 400);
  assert.equal((await api(`/innovations/${draft.id}/review`, 'admin', 'POST', { action: 'approve', revision: draft.revision })).status, 409);
  const pending = await create({ status: 'pending' });
  assert.equal((await api(`/innovations/${pending.id}/review`, 'admin', 'POST', { action: 'reject', reject_reason: ' ', revision: pending.revision })).status, 400);
  assert.equal((await api(`/innovations/${pending.id}/review`, 'admin', 'POST', { action: 'approve', revision: pending.revision })).status, 200);
  assert.equal((await api(`/innovations/${pending.id}/review`, 'reviewer', 'POST', { action: 'reject', reject_reason: 'Late decision', revision: pending.revision })).status, 409);
});
test('historical competition metadata persists and can be filtered independently of creation time', async () => {
  let project = await create({ status: 'pending', source_type: 'competition', competition_year: 2021, competition_name: 'Annual innovation contest', award: 'Second prize', team_members: 'Fixture team', project_department: 'Research', implementation_status: 'implemented', outcomes: 'Verified internal outcome' });
  assert.equal(project.competition_year, 2021);
  assert.equal(project.award, 'Second prize');
  assert.equal(project.implementation_status, 'implemented');
  assert.equal((await api(`/innovations/${project.id}/review`, 'admin', 'POST', { action: 'approve', revision: project.revision })).status, 200);
  const result = await api('/innovations?source_type=competition&competition_year=2021', '');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.data.map(row => row.id), [project.id]);
  const rejected = await api('/innovations', 'author', 'POST', { ...proposal, status: 'pending', source_type: 'competition', competition_year: 'yesterday' });
  assert.equal(rejected.status, 400);
});
test('admin can publish directly with truthful history; other roles and edits still require review', async () => {
  for (const user of ['author', 'reviewer']) {
    assert.equal((await api('/innovations', user, 'POST', { ...proposal, status: 'approved' })).status, 400, user + ' must not bypass review');
  }
  assert.equal((await api('/innovations', 'admin', 'POST', { title: 'Incomplete archive', status: 'approved' })).status, 400);
  assert.equal((await api('/innovations', 'admin', 'POST', { ...proposal, status: 'approved', source_type: 'competition' })).status, 400);
  const published = await api('/innovations', 'admin', 'POST', { ...proposal, status: 'approved', source_type: 'competition', competition_year: 2022 });
  assert.equal(published.status, 200);
  assert.equal(published.data.status, 'approved');
  const anonymous = await api(`/innovations/${published.data.id}`, '');
  assert.equal(anonymous.status, 200);
  assert.equal(anonymous.data.status, 'approved');
  assert.deepEqual((await api(`/innovations/${published.data.id}`, 'admin')).data.history.map(event => [event.action, event.to_status]), [['admin_publish', 'approved']]);
  assert.equal((await api(`/innovations/${published.data.id}`, 'admin', 'PUT', { title: 'Silent change', status: 'approved', revision: published.data.revision })).status, 400, 'editing published content must still re-enter review');
});
test('deleting a draft removes related comments likes and favorites in one operation', async () => {
  const project = await create();
  assert.equal((await api(`/comments/${project.id}`, 'author', 'POST', { content: 'A test discussion' })).status, 200);
  assert.equal((await api(`/innovations/${project.id}/like`, 'author', 'POST')).status, 200);
  assert.equal((await api(`/innovations/${project.id}/favorite`, 'author', 'POST')).status, 200);
  assert.equal((await api(`/innovations/${project.id}`, 'author', 'DELETE')).status, 200);
  assert.equal((await api(`/innovations/${project.id}`)).status, 404);
  const favorites = await api('/innovations/favorites');
  assert.equal(favorites.status, 200);
  assert.equal(favorites.data.some(item => item.id === project.id), false);
});
test('favorite status survives reload and follows current visibility', async () => {
  const project = await create();
  assert.equal((await api(`/innovations/${project.id}/favorite-status`)).data.favorited, false);
  assert.equal((await api(`/innovations/${project.id}/favorite`, 'author', 'POST')).data.favorited, true);
  assert.equal((await api(`/innovations/${project.id}/favorite-status`)).data.favorited, true);
  assert((await api('/innovations/favorites')).data.some(item => item.id === project.id));
});
