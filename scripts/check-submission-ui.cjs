// Component-handler checks with a small hook/Form harness; no browser or services.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'client/node_modules/typescript'));
let current;
const react = {
  useState(initial) {
    const h = current, i = h.index++;
    if (!h.slots[i]) h.slots[i] = { value: typeof initial === 'function' ? initial() : initial };
    return [h.slots[i].value, v => { h.slots[i].value = typeof v === 'function' ? v(h.slots[i].value) : v; }];
  },
  useRef(initial) {
    const h = current, i = h.index++;
    return h.slots[i] ||= { current: initial };
  },
  useEffect(fn, deps) {
    const h = current, i = h.index++, old = h.slots[i];
    if (!old || !deps || deps.some((d, n) => !Object.is(d, old.deps[n]))) {
      h.slots[i] = { deps, cleanup: old?.cleanup };
      h.effects.push(() => { h.slots[i].cleanup?.(); h.slots[i].cleanup = fn(); });
    }
  },
};
const jsx = (type, props, key) => ({ type, props: props || {}, key });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const plain = value => JSON.parse(JSON.stringify(value));
function nodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(x => nodes(x, predicate));
  return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate)];
}
function text(node) {
  if (node == null) return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  return text(node.props?.children);
}
function one(h, predicate) {
  const found = nodes(h.tree, predicate);
  assert.equal(found.length, 1, 'expected one matching UI control');
  return found[0];
}
const fixture = {
  id: 7, author_id: 1, title: 'Local fixture', summary: 'Original summary', content: 'Original body',
  category: '技术创新', tags: '自动化,测试', status: 'approved', revision: 4,
  source_type: 'competition', competition_year: 2023, competition_name: 'Fixture contest',
  award: '', team_members: 'Fixture team', project_department: 'Fixture department',
  implementation_status: 'pilot', outcomes: '',
  attachments: [{ id: 31, stored_name: 'fixture.pdf', original_name: 'Evidence.pdf', mime_type: 'application/pdf', size: 100 }],
};
function mount(page = 'SubmitPage', options = {}) {
  const h = { slots: [], effects: [], index: 0, params: { id: options.id === undefined ? '7' : options.id }, messages: [], calls: [], navigation: [], windowEvents: {} };
  const windowStub = {
    addEventListener(type, fn) { (h.windowEvents[type] ||= []).push(fn); },
    removeEventListener(type, fn) { h.windowEvents[type] = (h.windowEvents[type] || []).filter(f => f !== fn); },
  };
  let values = {};
  h.form = {
    resetFields() { values = {}; }, setFieldsValue(v) { Object.assign(values, v); },
    getFieldsValue() { return { ...values }; }, getFieldValue(k) { return values[k]; },
    async validateFields(names) {
      // Evaluate the actual Form.Item required rules exposed by the component.
      const fields = nodes(h.tree, n => n.type === 'Form.Item' && n.props.name && (!names || names.includes(n.props.name)));
      const invalid = fields.filter(n => (n.props.rules || []).some(r => r.required && (!values[n.props.name] || (r.whitespace && !String(values[n.props.name]).trim()))));
      if (invalid.length) throw { errorFields: invalid.map(n => ({ name: [n.props.name] })) };
      return { ...values };
    },
  };
  const record = (name, args) => h.calls.push({ name, args: plain(args) });
  const api = {
    innovationAPI: {
      getDetail: async id => { record('getDetail', [id]); return { data: plain(fixture) }; },
      create: async payload => { record('create', [payload]); return { data: { id: 8, status: payload.status, revision: 1 } }; },
      update: async (id, payload) => { record('update', [id, payload]); return { data: { id, status: payload.status, revision: 5, message: 'Saved fixture' } }; },
      getMy: async () => ({ data: [plain(fixture)] }), delete: async id => { record('delete', [id]); },
    },
    uploadAPI: { upload: async () => ({ data: {} }), remove: async name => { record('remove', [name]); } },
    aiAPI: { suggest: async payload => { record('suggest', [payload]); return { data: { suggestion: 'Local template', mode: 'local' } }; } },
  };
  for (const key of ['innovationAPI', 'uploadAPI', 'aiAPI']) Object.assign(api[key], options[key]);
  h.api = api;
  const stubs = Object.fromEntries(['Alert', 'Button', 'Card', 'Col', 'InputNumber', 'Popconfirm', 'Row', 'Space', 'Spin', 'Switch', 'Table', 'Tabs', 'Tag'].map(x => [x, x]));
  stubs.Input = Object.assign(() => {}, { TextArea: 'TextArea' });
  stubs.Form = Object.assign(() => {}, { Item: 'Form.Item', useForm: () => [h.form], useWatch: name => values[name] });
  stubs.Select = Object.assign(() => {}, { Option: 'Select.Option' });
  stubs.Upload = Object.assign(() => {}, { LIST_IGNORE: 'LIST_IGNORE' });
  stubs.message = Object.fromEntries(['error', 'warning', 'success', 'info'].map(level => [level, content => h.messages.push({ level, content })]));
  h.types = stubs;
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(root, 'client/src/pages', page + '.tsx'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, {
    module, exports: module.exports, console, FormData, AbortController, URL, window: windowStub,
    require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
      if (name === 'antd') return stubs;
      if (name === '@ant-design/icons') return new Proxy({}, { get: (_, k) => String(k) });
      if (name === 'react-router-dom') return { useParams: () => h.params, useNavigate: () => url => h.navigation.push(url), Link: 'Link' };
      if (name === 'react-markdown') return 'Markdown';
      if (name === 'dayjs') return () => ({ format: () => '2026-12-05' });
      if (name.endsWith('services/api')) return api;
      if (name.endsWith('services/aiConsent')) return { requestAIConsent: options.consent || (async () => ({ allowExternal: false })) };
      throw new Error('Unexpected import ' + name);
    },
  });
  h.component = module.exports.default;
  h.props = { user: options.user || { id: 1, role: 'user' } };
  h.render = () => {
    current = h; h.index = 0; h.tree = h.component(h.props);
    return h;
  };
  h.flush = async () => { for (const fn of h.effects.splice(0)) fn(); await tick(); h.render(); };
  h.unmount = () => h.slots.forEach(s => s?.cleanup?.());
  h.render();
  return h;
}
const save = h => one(h, n => n.type === 'Button' && text(n).includes('保存草稿')).props.onClick();
const submit = h => one(h, n => n.type === 'Button' && /提交建议|提交审核|重新提交/.test(text(n))).props.onClick();
const upload = h => one(h, n => n.type === h.types.Upload);
const writes = h => h.calls.filter(c => ['create', 'update'].includes(c.name));
const leave = h => {
  const event = { prevented: false, returnValue: 'untouched', preventDefault() { this.prevented = true; } };
  for (const fn of h.windowEvents.beforeunload || []) fn(event);
  return event;
};
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('editor accepts the server field limits and does not send incomplete AI input', async () => {
  const h = mount(); await h.flush();
  for (const [name, limit] of [['title', 200], ['summary', 1000], ['content', 50000]]) {
    const field = one(h, n => n.type === 'Form.Item' && n.props.name === name);
    assert(field.props.rules.some(rule => rule.max === limit), name + ' must match server limit');
  }
  h.form.setFieldsValue({ summary: '' });
  await one(h, n => n.type === 'Button' && text(n).includes('获取 AI 建议')).props.onClick();
  assert.equal(h.calls.filter(call => call.name === 'suggest').length, 0);
  assert(h.messages.some(m => m.content.includes('摘要')));
});

test('edit saves via update with loaded revision, archive values and attachment identity', async () => {
  const h = mount(); await h.flush();
  h.form.setFieldsValue({ title: 'Edited fixture' });
  await save(h);
  assert.equal(writes(h)[0]?.name, 'update', 'editing must not create another project');
  const [id, payload] = writes(h)[0].args;
  assert.equal(id, 7); assert.equal(payload.revision, 4); assert.equal(payload.title, 'Edited fixture');
  assert.equal(payload.content, 'Original body'); assert.equal(payload.status, 'draft');
  assert.equal(payload.tags, '自动化,测试', 'tags must match the persisted comma-separated API contract');
  assert.equal(payload.competition_year, 2023); assert.equal(payload.source_type, 'competition');
  assert.equal(payload.attachments[0].id, 31); assert.equal(payload.attachments[0].stored_name, 'fixture.pdf');
});

test('uploading and failed attachments block submission instead of being silently omitted', async () => {
  for (const status of ['uploading', 'error']) {
    const h = mount(); await h.flush();
    h.form.setFieldsValue({ title: 'Fixture', summary: 'Summary', content: 'Body', category: '其他' });
    upload(h).props.onChange({ fileList: [{ uid: 'new', name: 'new.pdf', status }] }); h.render();
    await submit(h);
    assert.equal(writes(h).length, 0, status + ' file must block the write');
    assert(h.messages.some(m => /附件|上传/.test(m.content)));
  }
});

test('409 preserves typed fields, shows server error and asks for an explicit reload', async () => {
  const h = mount('SubmitPage', { innovationAPI: { update: async () => { throw { response: { status: 409, data: { error: 'Fixture revision conflict' } } }; } } });
  await h.flush(); h.form.setFieldsValue({ title: 'Unsaved title', content: 'Unsaved body' });
  await save(h); h.render();
  assert.equal(h.form.getFieldValue('content'), 'Unsaved body'); assert.equal(h.form.getFieldValue('title'), 'Unsaved title');
  assert.equal(h.navigation.length, 0);
  assert(h.messages.some(m => m.content.includes('Fixture revision conflict')) || nodes(h.tree, n => n.type === 'Alert').some(n => String(n.props.message).includes('Fixture revision conflict')));
  assert(nodes(h.tree, n => n.type === 'Button').some(n => /重新加载/.test(text(n))), 'reload must be explicit rather than replacing typed data');
});

test('draft validates only its title while submission still requires body fields', async () => {
  const h = mount('SubmitPage', { id: null }); await h.flush();
  h.form.setFieldsValue({ title: 'Title-only draft' }); await save(h);
  assert.equal(writes(h).length, 1); assert.equal(writes(h)[0].name, 'create');
  const payload = writes(h)[0].args[0];
  assert.equal(payload.summary, ''); assert.equal(payload.content, ''); assert.equal(payload.category, '其他');
  const missing = mount('SubmitPage', { id: null }); await missing.flush();
  missing.form.setFieldsValue({ title: 'Incomplete submission' }); await submit(missing);
  assert.equal(writes(missing).length, 0);
});

test('double-click during validation makes only one write', async () => {
  const h = mount(); await h.flush();
  const gate = deferred(); h.form.validateFields = () => gate.promise;
  const first = save(h), second = save(h);
  gate.resolve(h.form.getFieldsValue()); await Promise.all([first, second]);
  assert.equal(writes(h).length, 1);
});

test('existing attachment removal stays local and can restore the same id', async () => {
  const h = mount(); await h.flush();
  const existing = upload(h).props.fileList[0]; assert.equal(existing.response.id, 31);
  assert.notEqual(await upload(h).props.onRemove(existing), false);
  upload(h).props.onChange({ fileList: [] }); h.render();
  assert.equal(h.calls.filter(c => c.name === 'remove').length, 0);
  const restore = one(h, n => n.type === 'Button' && /恢复/.test(text(n)));
  restore.props.onClick(); h.render(); await save(h);
  assert.equal(writes(h)[0].args[1].attachments[0].id, 31);
});

test('unbound upload removal failure keeps the selection and exposes server error', async () => {
  const h = mount('SubmitPage', { uploadAPI: { remove: async () => { throw { response: { data: { error: 'Fixture removal denied' } } }; } } });
  await h.flush();
  const file = { uid: 'new', name: 'new.pdf', status: 'done', response: { stored_name: 'new.pdf' } };
  upload(h).props.onChange({ fileList: [file] }); h.render();
  assert.equal(await upload(h).props.onRemove(file), false); h.render();
  assert.equal(upload(h).props.fileList.length, 1);
  assert(h.messages.some(m => m.content.includes('Fixture removal denied')));
});

test('AI consent cancel sends nothing; local and external choices are carried in payload', async () => {
  for (const permission of [undefined, { allowExternal: false }, { allowExternal: true, configuration: 'fixture-configuration' }]) {
    const h = mount('SubmitPage', { consent: async () => permission }); await h.flush();
    await one(h, n => n.type === 'Button' && /获取 AI 建议/.test(text(n))).props.onClick(); h.render();
    const calls = h.calls.filter(c => c.name === 'suggest');
    assert.equal(calls.length, permission === undefined ? 0 : 1);
    if (permission !== undefined) {
      assert.equal(calls[0].args[0].allowExternal, permission.allowExternal);
      assert.equal(calls[0].args[0].configuration, permission.configuration);
      assert(text(h.tree).includes('本地模板'));
    }
  }
});

test('non-author cannot edit and unmounted detail requests cannot populate fields', async () => {
  const unauthorized = mount('SubmitPage', { user: { id: 99, role: 'user' } }); await unauthorized.flush();
  assert.equal(nodes(unauthorized.tree, n => n.type === 'Button' && /保存草稿/.test(text(n))).length, 0);
  const gate = deferred(); const h = mount('SubmitPage', { innovationAPI: { getDetail: () => gate.promise } });
  await h.flush(); h.unmount(); gate.resolve({ data: fixture }); await tick();
  assert.notEqual(h.form.getFieldValue('title'), fixture.title);
});

test('My list ignores superseded responses and offers real edit links for every status', async () => {
  const requests = [];
  const h = mount('MyInnovations', { innovationAPI: { getMy: () => { const g = deferred(); requests.push(g); return g.promise; } } });
  await h.flush();
  one(h, n => n.type === 'Tabs').props.onChange('pending'); h.render(); await h.flush();
  requests[1].resolve({ data: [{ ...fixture, id: 8, status: 'pending' }] }); await tick(); h.render();
  requests[0].resolve({ data: [{ ...fixture, id: 9, status: 'draft' }] }); await tick(); h.render();
  const table = one(h, n => n.type === 'Table');
  assert.equal(table.props.dataSource[0].id, 8); assert(table.props.scroll.x);
  const action = table.props.columns.find(c => c.key === 'action');
  const title = table.props.columns.find(c => c.key === 'title').render('Fixture', fixture);
  assert.equal(title.type, 'Link'); assert.equal(title.props.to, '/detail/7');
  for (const status of ['draft', 'pending', 'approved', 'rejected']) {
    const row = action.render(null, { ...fixture, status });
    const link = nodes(row, n => n.type === 'Link' && n.props.to === '/submit/7');
    assert.equal(link.length, 1, status + ' must have an edit destination');
  }
});

test('My list failure is visible and retry can recover', async () => {
  let calls = 0;
  const h = mount('MyInnovations', { innovationAPI: { getMy: async () => { if (++calls === 1) throw { response: { data: { error: 'Fixture list unavailable' } } }; return { data: [fixture] }; } } });
  await h.flush();
  assert(nodes(h.tree, n => n.type === 'Alert').some(n => String(n.props.message).includes('Fixture list unavailable')));
  one(h, n => n.type === 'Button' && /重试/.test(text(n))).props.onClick(); h.render(); await h.flush();
  assert.equal(one(h, n => n.type === 'Table').props.dataSource.length, 1);
});

test('pending edit preserves the revision and competition year is optional only for drafts', async () => {
  const h = mount(); await h.flush(); await submit(h);
  assert.equal(writes(h)[0].name, 'update'); assert.equal(writes(h)[0].args[1].status, 'pending');
  assert.equal(writes(h)[0].args[1].revision, 4);
  const draft = mount(); await draft.flush(); draft.form.setFieldsValue({ competition_year: undefined });
  await save(draft); assert.equal(writes(draft).length, 1);
  const incomplete = mount(); await incomplete.flush(); incomplete.form.setFieldsValue({ competition_year: undefined });
  await submit(incomplete); assert.equal(writes(incomplete).length, 0);
});

test('attachment removal is serialized and saving waits until cleanup completes', async () => {
  const gate = deferred();
  const h = mount('SubmitPage', { uploadAPI: { remove: () => gate.promise } }); await h.flush();
  const files = ['a', 'b'].map(uid => ({ uid, name: uid + '.pdf', status: 'done', response: { stored_name: uid + '.pdf' } }));
  upload(h).props.onChange({ fileList: files }); h.render();
  const first = upload(h).props.onRemove(files[0]);
  // A second async removal would let Ant Upload apply two stale captured lists.
  const second = upload(h).props.onRemove(files[1]);
  await save(h); assert.equal(writes(h).length, 0);
  gate.resolve();
  assert.equal(await second, false, 'serialize removes to avoid restoring a deleted file from a stale list');
  assert.equal(await first, true);
});

test('removing one attachment cannot race another attachment upload', async () => {
  const h = mount(); await h.flush();
  const existing = upload(h).props.fileList[0];
  upload(h).props.onChange({ fileList: [existing, { uid: 'pending', name: 'pending.pdf', status: 'uploading' }] }); h.render();
  assert.equal(await upload(h).props.onRemove(existing), false);
  assert.equal(upload(h).props.fileList.length, 2);
});

test('legacy archive defaults are selected only in the editor and admin edits are allowed', async () => {
  const h = mount('SubmitPage', { user: { id: 99, role: 'admin' }, innovationAPI: { getDetail: async () => ({ data: { ...fixture, source_type: null, implementation_status: null, competition_year: null } }) } });
  await h.flush(); await save(h);
  assert.equal(writes(h)[0].args[1].source_type, 'daily');
  assert.equal(writes(h)[0].args[1].implementation_status, 'idea');
  assert.equal(writes(h)[0].args[1].competition_year, null);
  assert.equal(writes(h)[0].args[1].competition_name, '');
});

test('detail load errors can retry and superseded detail responses cannot replace the next route', async () => {
  let attempts = 0;
  const h = mount('SubmitPage', { innovationAPI: { getDetail: async () => { if (++attempts === 1) throw new Error('Fixture unavailable'); return { data: fixture }; } } });
  await h.flush(); assert(nodes(h.tree, n => n.type === 'Alert').some(n => String(n.props.message).includes('Fixture unavailable')));
  one(h, n => n.type === 'Button' && /重试/.test(text(n))).props.onClick(); h.render(); await h.flush();
  assert.equal(h.form.getFieldValue('title'), 'Local fixture');
  const requests = [];
  const next = mount('SubmitPage', { innovationAPI: { getDetail: () => { const gate = deferred(); requests.push(gate); return gate.promise; } } });
  await next.flush(); next.params = { id: '8' }; next.render(); await next.flush();
  requests[1].resolve({ data: { ...fixture, id: 8, title: 'Next route' } }); await tick(); next.render();
  requests[0].resolve({ data: fixture }); await tick(); next.render();
  assert.equal(next.form.getFieldValue('title'), 'Next route');
});

test('upload and AI errors surface server messages; markdown never renders remote images', async () => {
  const h = mount('SubmitPage', { uploadAPI: { upload: async () => { throw { response: { data: { error: 'Fixture upload denied' } } }; } }, aiAPI: { suggest: async () => { throw { response: { data: { error: 'Fixture AI disabled' } } }; } } });
  await h.flush();
  const file = new File(['fixture'], 'fixture.pdf', { type: 'application/pdf' }); file.uid = 'upload-fixture';
  let failed = false;
  await upload(h).props.customRequest({ file, onError: () => { failed = true; } });
  assert(failed); assert(h.messages.some(m => m.content.includes('Fixture upload denied')));
  await one(h, n => n.type === 'Button' && /获取 AI 建议/.test(text(n))).props.onClick();
  assert(h.messages.some(m => m.content.includes('Fixture AI disabled')));
  one(h, n => n.type === 'Button' && /预览正文/.test(text(n))).props.onClick(); h.render();
  const markdown = one(h, n => n.type === 'Markdown'); assert.equal(markdown.props.skipHtml, true);
  const renderedImage = markdown.props.components.img({ src: 'https://invalid.example/tracker.png', alt: 'Fixture' });
  assert.equal(nodes(renderedImage, n => n.type === 'img').length, 0);
});

test('admin direct publish is create-only, needs complete fields and is hidden from other roles', async () => {
  const admin = { id: 9, role: 'admin' };
  const publish = h => one(h, n => n.type === 'Popconfirm' && /直接入库/.test(String(n.props.title))).props.onConfirm();
  const h = mount('SubmitPage', { user: admin, id: null }); await h.flush();
  h.form.setFieldsValue({ title: 'Archive result', summary: 'Summary', content: 'Body', category: '其他' });
  await publish(h);
  assert.equal(writes(h)[0]?.name, 'create');
  assert.equal(writes(h)[0].args[0].status, 'approved');
  assert(h.navigation.includes('/my'));
  const incomplete = mount('SubmitPage', { user: admin, id: null }); await incomplete.flush();
  incomplete.form.setFieldsValue({ title: 'Only title' });
  await publish(incomplete);
  assert.equal(writes(incomplete).length, 0, 'incomplete content must not publish');
  for (const options of [{ id: null }, { user: admin }]) {
    const other = mount('SubmitPage', options); await other.flush();
    assert.equal(nodes(other.tree, n => /直接入库/.test(text(n))).length, 0, 'direct publish must be admin-create-only');
  }
});

test('unsaved edits and attachment changes warn before leaving; clean or saved pages do not', async () => {
  const h = mount('SubmitPage', { id: null }); await h.flush();
  assert.equal(leave(h).prevented, false, 'clean new form must not warn');
  const form = one(h, n => n.type === h.types.Form);
  assert.equal(typeof form.props.onValuesChange, 'function', 'form must report user edits');
  form.props.onValuesChange();
  assert.equal(leave(h).prevented, true, 'typed edits must warn before leaving');
  h.form.setFieldsValue({ title: 'Unsaved draft' }); await save(h);
  assert.equal(leave(h).prevented, false, 'saved draft must not warn');
  const files = mount('SubmitPage', { id: null }); await files.flush();
  upload(files).props.onChange({ fileList: [{ uid: 'n', name: 'n.pdf', status: 'done', response: { stored_name: 'n.pdf' } }] });
  assert.equal(leave(files).prevented, true, 'attachment selection must warn');
  const edit = mount(); await edit.flush();
  one(edit, n => n.type === edit.types.Form).props.onValuesChange();
  assert.equal(leave(edit).prevented, true);
  edit.unmount();
  assert.equal((edit.windowEvents.beforeunload || []).length, 0, 'unmount must remove the listener');
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try { await fn(); console.log('PASS:', name); }
    catch (error) { failures++; console.error('FAIL:', name, '\n ', error.message); }
  }
  console.log(`${tests.length - failures}/${tests.length} passed (component-handler units, not browser E2E).`);
  if (failures) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
