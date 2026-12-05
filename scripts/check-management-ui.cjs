// Component handlers only; browser interaction and layout are tested separately.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'client/node_modules/typescript'));
let current;
const react = {
  useState(initial) { const h = current, i = h.index++; h.slots[i] ||= { value: typeof initial === 'function' ? initial() : initial }; return [h.slots[i].value, value => { h.slots[i].value = typeof value === 'function' ? value(h.slots[i].value) : value; }]; },
  useRef(initial) { const h = current, i = h.index++; return h.slots[i] ||= { current: initial }; },
  useEffect(fn, deps) { const h = current, i = h.index++, old = h.slots[i]; if (!old || !deps || deps.some((x, n) => !Object.is(x, old.deps[n]))) { h.slots[i] = { deps, cleanup: old?.cleanup }; h.effects.push(() => { h.slots[i].cleanup?.(); h.slots[i].cleanup = fn(); }); } },
};
const jsx = (type, props, key) => ({ type, props: props || {}, key });
const plain = x => JSON.parse(JSON.stringify(x));
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; };
function nodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(x => nodes(x, predicate));
  return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate), ...(node.props?.items || []).flatMap(x => nodes(x.children, predicate))];
}
function text(node) { return node == null ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join('') : text(node.props?.children); }
const project = { id: 7, title: 'Fixture project', revision: 9, author_id: 2, status: 'pending' };
function mount(file, options = {}) {
  const h = { index: 0, slots: [], effects: [], calls: [], messages: [], navigation: [], token: 'fixture-token', params: new URLSearchParams(options.query || '') };
  const record = name => async (...args) => { h.calls.push({ name, args: plain(args) }); return { data: {} }; };
  const api = {
    innovationAPI: { getPending: async () => ({ data: [project] }), getStats: async () => ({ data: {} }), review: record('review'), getFavorites: async () => ({ data: [project] }), getList: async params => { h.calls.push({ name: 'getList', args: plain([params]) }); return { data: { data: [], total: 0 } }; } },
    adminAPI: { getUsers: async () => ({ data: [] }), getInnovations: async () => ({ data: [] }), getNotifications: async () => ({ data: { notifications: [], unread: 0 } }), getAIConfig: async () => ({ data: { enabled: false, baseUrl: 'http://127.0.0.1:1/v1', model: 'fixture', mode: 'disabled' } }), importExcel: async (...args) => { h.calls.push({ name: 'importExcel', args: plain(args) }); return { data: { valid: true, rows: [{ title: 'Fixture' }], errors: [], message: 'Imported' } }; } },
    authAPI: { updateProfile: record('updateProfile'), changePassword: record('changePassword') },
  };
  for (const key of Object.keys(api)) Object.assign(api[key], options[key]);
  const stubs = Object.fromEntries(['Alert','Button','Card','Col','Row','Space','Spin','Switch','Table','Tabs','Tag','Modal','Popconfirm','Badge','Avatar','Drawer','Empty','Dropdown','Upload','Input','Select','List','Layout'].map(x => [x, Object.assign(function(){}, { displayName:x })]));
  stubs.Input.TextArea = 'TextArea'; stubs.Input.Password = 'Password'; stubs.Select.Option = 'Option'; stubs.List.Item = Object.assign(function(){}, { Meta:'ListMeta' }); stubs.Layout.Header = 'Header'; stubs.Layout.Content = 'Content';
  stubs.Form = Object.assign(function(){}, { Item:'Form.Item', useForm: () => { const ref = react.useRef(); if (!ref.current) ref.current = { values: {}, resetFields() { this.values = {}; }, setFieldsValue(v) { Object.assign(this.values, v); }, async validateFields() { return this.values; } }; return [ref.current]; } });
  stubs.message = Object.fromEntries(['success','error','warning','info'].map(level => [level, value => h.messages.push({ level, value })]));
  const mod = { exports:{} };
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'client/src', file), 'utf8'), { compilerOptions: { target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, esModuleInterop:true } }).outputText;
  vm.runInNewContext(code, { module:mod, exports:mod.exports, console, TextEncoder, URL, URLSearchParams, Blob, localStorage:{ getItem:()=> h.token }, require(name) {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs:jsx, Fragment:'Fragment' };
    if (name === 'antd') return stubs;
    if (name === '@ant-design/icons') return new Proxy({}, { get:(_,k)=>String(k) });
    if (name === 'react-router-dom') return { Link:'Link', NavLink:'NavLink', Outlet:'Outlet', useLocation:()=>({ pathname:'/admin' }), useSearchParams:()=>[h.params, update=>{ h.params=typeof update==='function'?update(h.params):update; }], useNavigate:()=> url => h.navigation.push(url) };
    if (name === 'dayjs') return () => ({ format:()=> '2026-12-05' });
    if (name.endsWith('services/api')) return api;
    if (name.endsWith('ProjectCard')) return 'ProjectCard';
    if (name.endsWith('.css')) return {};
    if (name === 'xlsx') return { read:()=>({ SheetNames:['Projects'], Sheets:{ Projects:{} } }), utils:{ sheet_to_json:()=>[{ 标题:'Fixture', 摘要:'Fixture', 详细内容:'Fixture' }] } };
    throw new Error('Unexpected import '+name);
  } });
  h.props = { user:{ id:1, role:'admin', username:'fixture', display_name:'Fixture' }, ...options.props };
  h.render = () => { current=h; h.index=0; h.tree=mod.exports.default(h.props); return h; };
  h.flush = async () => { for (const effect of h.effects.splice(0)) effect(); await tick(); h.render(); };
  h.find = (type, label) => nodes(h.tree, n => n.type === (stubs[type] || type) && (label === undefined || text(n).includes(label)));
  h.types = stubs;
  h.render();
  return h;
}

test('archive filters survive URL navigation and reset together', async () => {
  const h=mount('pages/ExplorePage.tsx',{ query:'source_type=competition&competition_year=2023&implementation_status=pilot' }); await h.flush();
  assert.deepEqual(h.calls.find(c=>c.name==='getList').args[0],{ page:1,limit:12,sort:'latest',source_type:'competition',competition_year:2023,implementation_status:'pilot' });
  h.find('Button','重置筛选')[0].props.onClick(); h.render(); await h.flush();
  assert.equal(h.params.toString(),'');
});

test('catalog normalizes invalid URL pages before requesting the server', async () => {
  for (const [value, expected] of [['0',1],['-1',1],['1.5',1],['invalid',1],['1000001',1],['9007199254740991',1],['1000000',1000000],['2',2]]) {
    const h=mount('pages/ExplorePage.tsx',{ query:new URLSearchParams({ page:value }).toString() }); await h.flush();
    assert.equal(h.calls.find(c=>c.name==='getList').args[0].page,expected,`URL page ${value}`);
  }
});

test('catalog bounds URL searches without discarding archive filters', async () => {
  const h=mount('pages/ExplorePage.tsx',{ query:new URLSearchParams({ search:'  '+ '项'.repeat(201)+'  ',source_type:'competition',competition_year:'2023' }).toString() }); await h.flush();
  const query=h.calls.find(c=>c.name==='getList').args[0];
  assert.equal(query.search,'项'.repeat(200));
  assert.equal(query.source_type,'competition'); assert.equal(query.competition_year,2023);
  assert.equal(h.find('Input')[0].props.value,'项'.repeat(200));
  assert.equal(h.find('Input')[0].props.maxLength,200);
});

test('catalog search submission bounds input, resets page and preserves sorting', async () => {
  const h=mount('pages/ExplorePage.tsx',{ query:'page=2&sort=hot&source_type=daily' }); await h.flush();
  h.find('Input')[0].props.onChange({ target:{ value:'  '+ '查'.repeat(201)+'  ' } }); h.render();
  h.find('form')[0].props.onSubmit({ preventDefault(){} }); h.render(); await h.flush();
  assert.equal(h.params.get('search'),'查'.repeat(200));
  assert.equal(h.params.get('page'),null); assert.equal(h.params.get('sort'),'hot');
  assert.equal(h.calls.filter(c=>c.name==='getList').at(-1).args[0].source_type,'daily');
  h.find('Input')[0].props.onChange({ target:{ value:'' } }); h.render(); await h.flush();
  assert.equal(h.params.get('search'),null);
  assert.equal(h.calls.filter(c=>c.name==='getList').at(-1).args[0].search,undefined);
});

test('review approval passes displayed revision and invalidates the collection', async () => {
  let changed=0;
  const h=mount('pages/AdminPage.tsx', { props:{ onProjectChange:()=>changed++ } }); await h.flush();
  const table=h.find('Table').find(n=>n.props.dataSource[0]?.id===7);
  const actions=table.props.columns.find(c=>c.key==='action').render(null, project);
  const confirmation=nodes(actions,n=>n.type===h.types.Popconfirm)[0];
  assert(confirmation,'approval must require confirmation');
  await confirmation.props.onConfirm();
  assert.deepEqual(h.calls.find(c=>c.name==='review').args,[7,{ action:'approve',revision:9 }]);
  assert.equal(changed,1);
});

test('reject preserves text on version conflict and blocks empty reasons', async () => {
  const h=mount('pages/AdminPage.tsx',{ innovationAPI:{ review:async()=>{ throw { response:{ status:409,data:{ error:'项目已被修改' } } }; } } }); await h.flush();
  const table=h.find('Table').find(n=>n.props.dataSource[0]?.id===7);
  const actions=table.props.columns.find(c=>c.key==='action').render(null,project);
  await nodes(actions,n=>n.type===h.types.Button && text(n)==='驳回')[0].props.onClick(); h.render();
  let modal=h.find('Modal').find(n=>n.props.title==='驳回原因');
  await modal.props.onOk(); h.render();
  assert(h.messages.some(m=>String(m.value).includes('原因')));
  h.find('TextArea')[0].props.onChange({ target:{ value:'需要补充验证证据' } }); h.render();
  modal=h.find('Modal').find(n=>n.props.title==='驳回原因'); await modal.props.onOk(); h.render();
  assert.equal(h.find('TextArea')[0].props.value,'需要补充验证证据');
  assert(h.find('Modal').find(n=>n.props.title==='驳回原因').props.open);
  assert(h.messages.some(m=>String(m.value).includes('修改')));
});

test('import previews before confirmation and failed confirmation preserves preview', async () => {
  const calls=[];
  const h=mount('pages/AdminPage.tsx',{ adminAPI:{ importExcel:async(data,mode)=>{ calls.push(mode); if(mode==='confirm') throw { response:{ data:{ error:'重复项目' } } }; return { data:{ valid:true,rows:data,errors:[] } }; } } }); await h.flush();
  await h.find('Upload')[0].props.beforeUpload({ name:'fixture.xlsx',size:100,arrayBuffer:async()=>new ArrayBuffer(0) }); await tick(); h.render();
  assert.deepEqual(calls,['preview']);
  const modal=h.find('Modal').find(n=>n.props.title==='导入预览'); assert(modal?.props.open);
  await modal.props.onOk(); h.render();
  assert.deepEqual(calls,['preview','confirm']);
  assert(h.find('Modal').find(n=>n.props.title==='导入预览').props.open);
});

test('management data errors remain visible instead of masquerading as empty tables', async () => {
  const h=mount('pages/AdminPage.tsx',{ innovationAPI:{ getPending:async()=>{ throw new Error('offline'); } } }); await h.flush();
  assert(h.find('Alert').some(n=>String(n.props.message).includes('加载失败')));
});

test('layout waits for logout and never announces success on failure', async () => {
  const gate=deferred(); const h=mount('components/MainLayout.tsx',{ props:{ onLogout:()=>gate.promise } }); await h.flush();
  const result=h.find('Dropdown')[0].props.menu.onClick({ key:'logout' });
  assert.equal(h.messages.length,0); assert.equal(h.navigation.length,0);
  gate.resolve(false); await result; await tick();
  assert.equal(h.messages.length,0); assert.equal(h.navigation.length,0);
});

test('favorites distinguishes network errors from empty collections and retries', async () => {
  let fail=true;
  const h=mount('pages/FavoritesPage.tsx',{ innovationAPI:{ getFavorites:async()=>{ if(fail) throw new Error('offline'); return { data:[] }; } } }); await h.flush();
  assert.equal(h.find('Alert').length,1); assert.equal(h.find('Empty').length,0);
  fail=false; h.find('Alert')[0].props.action.props.onClick(); h.render(); await h.flush();
  assert.equal(h.find('Empty').length,1);
});

test('account ignores stale profile and password results after another login', async () => {
  for (const kind of ['profile', 'password']) {
    const gate=deferred(); let changed=0,ended=0;
    const h=mount('pages/AccountPage.tsx',{ authAPI:{ updateProfile:()=>gate.promise,changePassword:()=>gate.promise },props:{ onUserChange:()=>changed++,onSessionEnd:()=>ended++ } }); await h.flush();
    const pending=h.find('Form')[kind==='profile'?0:1].props.onFinish({ display_name:'Old account',old_password:'old-fixture',new_password:'new-fixture' });
    h.token='new-session'; gate.resolve({ data:{ id:1,display_name:'Old account' } }); await pending;
    assert.equal(changed,0); assert.equal(ended,0); assert.deepEqual(h.navigation,[]); assert.equal(h.messages.length,0);
  }
});

test('account password failure preserves inputs and does not end the session', async () => {
  let ended=0;
  const h=mount('pages/AccountPage.tsx',{ authAPI:{ changePassword:async()=>{ throw new Error('offline'); } },props:{ onSessionEnd:()=>ended++,onUserChange:()=>{} } }); await h.flush();
  const form=h.find('Form')[1]; form.props.form.setFieldsValue({ new_password:'unsaved-fixture' });
  await form.props.onFinish({ old_password:'old-fixture',new_password:'unsaved-fixture' }); h.render();
  assert.equal(form.props.form.values.new_password,'unsaved-fixture'); assert.equal(ended,0); assert.deepEqual(h.navigation,[]); assert.equal(h.find('Alert').length,1);
});

test('account password success ends session only after response', async () => {
  let ended=0; const gate=deferred();
  const h=mount('pages/AccountPage.tsx',{ authAPI:{ changePassword:()=>gate.promise }, props:{ onSessionEnd:()=>ended++,onUserChange:()=>{} } }); await h.flush();
  const form=h.find('Form')[1]; const pending=form.props.onFinish({ old_password:'old-fixture',new_password:'new-fixture' });
  assert.equal(ended,0); gate.resolve({ data:{} }); await pending;
  assert.equal(ended,1); assert.deepEqual(h.navigation,['/login']);
});
