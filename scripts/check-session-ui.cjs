const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'client/node_modules/typescript'));
const tests = [];
const test = (name, run) => tests.push({ name, run });
const flush = () => new Promise(resolve => setImmediate(resolve));
const jsx = (type, props, key) => ({ type, props: props || {}, key });

function load(relativePath, imports, globals = {}) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    esModuleInterop: true, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, URL, console,
    require(name) {
      if (Object.hasOwn(imports, name)) return imports[name];
      throw new Error('Unexpected import ' + name);
    },
    ...globals,
  }, { filename: relativePath });
  return module.exports;
}

function storage(token = 'current-token') {
  const data = new Map(token ? [['token', token], ['user', JSON.stringify({ id: 1, role: 'admin' })]] : []);
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  };
}

function apiHarness() {
  const localStorage = storage();
  const window = { location: { pathname: '/my', href: '/my' } };
  const h = { localStorage, window, calls: [] };
  const instance = {
    interceptors: {
      request: { use(handler) { h.request = handler; } },
      response: { use(success, failure) { h.success = success; h.failure = failure; } },
    },
  };
  for (const method of ['get', 'post', 'put', 'delete']) {
    instance[method] = (...args) => { h.calls.push([method, ...args]); return Promise.resolve({ data: {} }); };
  }
  h.api = load('client/src/services/api.ts', { axios: { create: () => instance } }, { localStorage, window });
  return h;
}

for (const [label, status] of [['permission denied', 403], ['network failure', undefined], ['server failure', 503], ['consent conflict', 409]]) {
  test(`${label} preserves login and does not retry`, async () => {
    const h = apiHarness();
    const error = { config: { headers: { Authorization: 'Bearer current-token' } }, ...(status ? { response: { status } } : {}) };
    await assert.rejects(h.failure(error), actual => actual === error);
    assert.equal(h.localStorage.getItem('token'), 'current-token');
    assert.notEqual(h.localStorage.getItem('user'), null);
    assert.equal(h.window.location.href, '/my');
    assert.equal(h.calls.length, 0);
  });
}

test('401 clears only the current bearer session', async () => {
  const h = apiHarness();
  const config = h.request({ headers: {} });
  assert.equal(config.headers.Authorization, 'Bearer current-token');
  await assert.rejects(h.failure({ config, response: { status: 401 } }));
  assert.equal(h.localStorage.getItem('token'), null);
  assert.equal(h.localStorage.getItem('user'), null);
  assert.equal(h.window.location.href, '/login');
});

test('late old-token and unauthenticated 401 cannot clear a newer login', async () => {
  const h = apiHarness();
  const oldRequest = h.request({ headers: {} });
  h.localStorage.setItem('token', 'new-token');
  for (const config of [oldRequest, { headers: {} }]) {
    await assert.rejects(h.failure({ config, response: { status: 401 } }));
    assert.equal(h.localStorage.getItem('token'), 'new-token');
    assert.notEqual(h.localStorage.getItem('user'), null);
    assert.equal(h.window.location.href, '/my');
  }
});

test('API wrappers send revision, account status, and explicit consent defaults', async () => {
  const h = apiHarness();
  await h.api.authAPI.logout();
  await h.api.innovationAPI.getFavoriteStatus(7);
  await h.api.innovationAPI.getFavorites();
  await h.api.innovationAPI.deleteAttachment(7, 4, 3);
  await h.api.adminAPI.updateUserStatus(2, false);
  await h.api.aiAPI.getStatus();
  await h.api.aiAPI.analyze(7);
  await h.api.aiAPI.analyze(7, { allowExternal: true, configuration: 'test-configuration' });
  await h.api.aiAPI.ask('Question');
  await h.api.aiAPI.ask('Question', { allowExternal: true, configuration: 'test-configuration' });
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [
    ['post', '/auth/logout'],
    ['get', '/innovations/7/favorite-status'],
    ['get', '/innovations/favorites'],
    ['delete', '/innovations/7/attachments/4', { data: { revision: 3 } }],
    ['put', '/admin/users/2/status', { is_active: false }],
    ['get', '/ai/status'],
    ['post', '/ai/analyze/7', { allowExternal: false }],
    ['post', '/ai/analyze/7', { allowExternal: true, configuration: 'test-configuration' }],
    ['post', '/ai/ask', { question: 'Question', allowExternal: false }],
    ['post', '/ai/ask', { question: 'Question', allowExternal: true, configuration: 'test-configuration' }],
  ]);
});

function consentHarness(status, failure) {
  const h = { confirms: [], statusCalls: 0 };
  h.request = load('client/src/services/aiConsent.ts', {
    antd: { Modal: { confirm(config) { h.confirms.push(config); } } },
    './api': { aiAPI: { getStatus: async () => {
      h.statusCalls++;
      if (failure) throw failure;
      return { data: status };
    } } },
  }).requestAIConsent;
  return h;
}

const realStatus = {
  enabled: true, mode: 'real', endpoint: 'https://name:secret@ai.example.test/v1?api_key=hidden',
  model: 'test-model', apiKey: 'never-display-this', configuration: 'a'.repeat(64),
};

test('real consent cancel returns undefined and never invokes the send callback', async () => {
  const h = consentHarness(realStatus);
  let sends = 0;
  const result = h.request('标题、摘要、分类和正文').then(allowed => {
    if (allowed !== undefined) sends++;
    return allowed;
  });
  await flush();
  assert.equal(h.confirms.length, 1);
  assert.equal(sends, 0);
  const prompt = JSON.stringify(h.confirms[0]);
  for (const field of ['标题', '摘要', '分类', '正文', 'https://ai.example.test', 'test-model', '公司', '个人']) assert(prompt.includes(field));
  for (const secret of ['secret', 'hidden', 'api_key', 'never-display-this']) assert(!prompt.includes(secret));
  h.confirms[0].onCancel();
  assert.equal(await result, undefined);
  assert.equal(sends, 0);
});

test('real consent requires explicit acceptance and binds the configuration', async () => {
  const h = consentHarness(realStatus);
  let settled = false;
  const result = h.request('问题文本').then(value => { settled = true; return value; });
  await flush();
  assert.equal(settled, false);
  h.confirms[0].onOk();
  assert.deepEqual(JSON.parse(JSON.stringify(await result)), { allowExternal: true, configuration: realStatus.configuration });
  assert.equal(h.statusCalls, 1);
});

test('local mode refuses external sending without an external consent dialog', async () => {
  const h = consentHarness({ enabled: true, mode: 'local', endpoint: null, model: 'local' });
  assert.deepEqual(JSON.parse(JSON.stringify(await h.request('标题和正文'))), { allowExternal: false });
  assert.equal(h.confirms.length, 0);
});

test('real mode without a valid configuration fingerprint stops before confirmation', async () => {
  for (const configuration of [undefined, null, '', 'invalid', 123]) {
    const h = consentHarness({ ...realStatus, configuration });
    const rejected = assert.rejects(h.request('标题'), /配置不完整/);
    await flush();
    if (h.confirms.length) h.confirms[0].onCancel();
    await rejected;
    assert.equal(h.confirms.length, 0);
  }
});

test('disabled and status failure stop with clear safe errors', async () => {
  for (const h of [
    consentHarness({ enabled: false, mode: 'disabled', endpoint: null, model: '' }),
    consentHarness(null, new Error('provider secret never-display-this')),
  ]) {
    await assert.rejects(h.request('标题'), error => {
      assert(error.message.length > 5);
      assert(!error.message.includes('never-display-this'));
      return true;
    });
    assert.equal(h.confirms.length, 0);
    assert.equal(h.statusCalls, 1);
  }
});

let current;
const react = {
  useState(initial) {
    const h = current, i = h.index++;
    if (!h.slots[i]) h.slots[i] = { value: typeof initial === 'function' ? initial() : initial };
    return [h.slots[i].value, value => { h.slots[i].value = typeof value === 'function' ? value(h.slots[i].value) : value; }];
  },
  useRef(initial) {
    const h = current, i = h.index++;
    if (!h.slots[i]) h.slots[i] = { current: initial };
    return h.slots[i];
  },
  useEffect(fn, deps) {
    const h = current, i = h.index++, previous = h.slots[i];
    if (!previous || deps.some((value, n) => !Object.is(value, previous.deps[n]))) {
      previous?.cleanup?.();
      const slot = { deps };
      h.slots[i] = slot;
      h.effects.push(() => { slot.cleanup = fn(); });
    }
  },
  lazy(factory) { return { $$typeof: 'react.lazy', factory }; },
  Suspense: 'Suspense',
};
function nodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(value => nodes(value, predicate));
  return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate), ...nodes(node.props?.action, predicate)];
}
function one(h, predicate) {
  const found = nodes(h.tree, predicate);
  assert.equal(found.length, 1, 'expected one matching rendered element');
  return found[0];
}
const verifiedUser = { id: 1, username: 'tester', display_name: 'Tester', email: '', department: '', role: 'user' };
function appHarness(token = 'current-token') {
  const h = {
    slots: [], effects: [], localStorage: storage(token), messages: [], navigations: [],
    location: { pathname: '/my', state: null },
    auth: { getMe: async () => ({ data: verifiedUser }), logout: async () => ({ data: {} }) },
  };
  const imports = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-router-dom': { Routes: 'Routes', Route: 'Route', Navigate: 'Navigate', useLocation: () => h.location, useNavigate: () => (...args) => h.navigations.push(args) },
    antd: { Spin: 'Spin', Alert: 'Alert', Button: 'Button', message: { error: value => h.messages.push(value), success: value => h.messages.push(value) } },
    './services/api': { authAPI: h.auth },
  };
  for (const name of ['LoginPage', 'HomePage', 'ExplorePage', 'DetailPage', 'SubmitPage', 'MyInnovations', 'AdminPage', 'AccountPage', 'FavoritesPage']) imports['./pages/' + name] = { __esModule: true, default: name };
  imports['./components/MainLayout'] = 'MainLayout';
  h.App = load('client/src/App.tsx', imports, { localStorage: h.localStorage });
  h.render = () => { current = h; h.index = 0; h.tree = h.App.default(); return h; };
  h.flush = async () => { for (const fn of h.effects.splice(0)) fn(); await flush(); h.render(); };
  h.route = routePath => one(h, node => node.type === 'Route' && node.props.path === routePath).props.element;
  h.page = async routePath => {
    const type = h.route(routePath).type;
    return type?.$$typeof === 'react.lazy' ? (await type.factory()).default : type;
  };
  h.layout = () => one(h, node => node.type === 'Route' && node.props.element?.type === 'MainLayout').props.element;
  return h;
}

for (const [label, failure] of [['network', new Error('offline')], ['server', { response: { status: 503 } }], ['permission', { response: { status: 403 } }]]) {
  test(`${label} getMe failure retains storage behind a visible retry boundary`, async () => {
    const h = appHarness();
    h.auth.getMe = async () => { throw failure; };
    h.render();
    assert.equal(nodes(h.tree, node => node.type === 'Route').length, 0);
    await h.flush();
    assert.equal(h.localStorage.getItem('token'), 'current-token');
    assert.notEqual(h.localStorage.getItem('user'), null);
    assert.equal(nodes(h.tree, node => node.type === 'Route').length, 0, 'cached admin role must not unlock routes');
    one(h, node => node.type === 'Alert');
    const retry = one(h, node => node.type === 'Button' && typeof node.props.onClick === 'function');
    h.auth.getMe = async () => ({ data: verifiedUser });
    retry.props.onClick(); h.render(); await h.flush();
    assert.equal(h.layout().props.user.role, 'user');
    assert.equal(h.route('/admin').type, 'Navigate');
  });
}

test('getMe 401 invalidates only its own session', async () => {
  const h = appHarness();
  h.auth.getMe = async () => { throw { response: { status: 401 } }; };
  h.render(); await h.flush();
  assert.equal(h.localStorage.getItem('token'), null);
  assert.equal(h.localStorage.getItem('user'), null);
  assert.equal(h.layout().props.user, null);
});

test('logout awaits revocation, ignores duplicate clicks, preserves session on failure, and can retry', async () => {
  const h = appHarness();
  let rejectLogout, resolveLogout, calls = 0;
  h.auth.logout = () => { calls++; return new Promise((resolve, reject) => { resolveLogout = resolve; rejectLogout = reject; }); };
  h.render(); await h.flush();
  const logout = h.layout().props.onLogout;
  const pending = logout();
  const duplicate = logout();
  assert.equal(calls, 1);
  assert.equal(h.localStorage.getItem('token'), 'current-token');
  rejectLogout(new Error('offline'));
  await Promise.all([pending, duplicate]); h.render();
  assert.equal(h.localStorage.getItem('token'), 'current-token');
  assert.notEqual(h.localStorage.getItem('user'), null);
  assert.equal(h.layout().props.user.id, 1);
  assert(h.messages.length > 0 || nodes(h.tree, node => node.type === 'Alert').length > 0, 'logout failure must be visible');
  const retry = h.layout().props.onLogout();
  assert.equal(calls, 2);
  assert.equal(h.localStorage.getItem('token'), 'current-token');
  resolveLogout({ data: {} }); await retry; h.render();
  assert.equal(h.localStorage.getItem('token'), null);
  assert.equal(h.localStorage.getItem('user'), null);
  assert.equal(h.layout().props.user, null);
});

test('late logout completion cannot erase a newer session', async () => {
  const h = appHarness();
  let resolveLogout;
  h.auth.logout = () => new Promise(resolve => { resolveLogout = resolve; });
  h.render(); await h.flush();
  const pending = h.layout().props.onLogout();
  h.localStorage.setItem('token', 'new-token');
  h.localStorage.setItem('user', 'new-user');
  resolveLogout({ data: {} }); await pending;
  assert.equal(h.localStorage.getItem('token'), 'new-token');
  assert.equal(h.localStorage.getItem('user'), 'new-user');
});

test('edit and collection routes invalidate lists while preserving reader background routes', async () => {
  const h = appHarness();
  const backgroundLocation = { pathname: '/explore' };
  h.location = { pathname: '/detail/7', state: { backgroundLocation } };
  h.render(); await h.flush();
  assert.equal(await h.page('/submit/:id'), 'SubmitPage');
  for (const routePath of ['/submit', '/submit/:id', '/my']) {
    const page = h.route(routePath);
    assert.equal(typeof page.props.onProjectChange, 'function');
    page.props.onProjectChange(); h.render();
  }
  for (const routePath of ['/submit', '/submit/:id', '/my', '/']) {
    assert.equal(h.route(routePath).props.refreshKey, 3);
  }
  assert.equal(one(h, node => node.type === 'Routes' && node.props.location).props.location, backgroundLocation);
  const modal = one(h, node => node.type === 'Route' && node.props.element?.props.modal).props.element;
  modal.props.onClose();
  assert.deepEqual(h.navigations, [[-1]]);
});

test('route pages are code-split behind a visible suspense fallback', async () => {
  const h = appHarness(); h.render(); await h.flush();
  const boundaries = nodes(h.tree, node => node.type === 'Suspense');
  assert(boundaries.length >= 1, 'lazy routes need a suspense boundary');
  assert(boundaries.every(node => node.props.fallback), 'loading fallback must be renderable');
  for (const routePath of ['/', '/explore', '/detail/:id', '/submit', '/submit/:id', '/my', '/account', '/favorites']) {
    assert.equal(h.route(routePath).type?.$$typeof, 'react.lazy', routePath + ' must load on demand');
  }
  assert.equal(await h.page('/'), 'HomePage');
  assert.equal(await h.page('/detail/:id'), 'DetailPage');
});

(async () => {
  let failed = 0;
  for (const { name, run } of tests) {
    try { await run(); console.log('PASS:', name); }
    catch (error) { failed++; console.error('FAIL:', name, '\n', error); }
  }
  console.log(`${tests.length - failed}/${tests.length} session/consent handler checks passed (not browser E2E; no network/provider calls).`);
  if (failed) process.exitCode = 1;
})();
