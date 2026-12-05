const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'client/node_modules/typescript'));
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
    const h = current, i = h.index++, old = h.slots[i];
    if (!old || !deps || deps.some((d, n) => !Object.is(d, old.deps[n]))) {
      h.slots[i] = { deps };
      h.effects.push(fn);
    }
  },
  useLayoutEffect() {},
  useId() { return 'test-reader'; },
};
function render(component, props, h = { slots: [], effects: [] }) {
  current = h; h.index = 0;
  h.tree = component(props);
  return h;
}
async function effects(h) {
  for (const fn of h.effects.splice(0)) fn();
  await new Promise(resolve => setImmediate(resolve));
}
const jsx = (type, props, key) => ({ type, props: props || {}, key });
function nodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(x => nodes(x, predicate));
  return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate)];
}
function one(h, predicate) {
  const matches = nodes(h.tree, predicate);
  assert.equal(matches.length, 1);
  return matches[0];
}
const project = { id: 7, title: 'Local unit-test project', content: 'Body', author_id: 1, status: 'approved', likes_count: 0, comments_count: 1, attachments: [] };
const api = {
  innovationAPI: {
    getDetail: async () => ({ data: project }),
    getLikeStatus: async () => ({ data: { liked: false } }),
    like: async () => ({ data: { liked: true } }),
  },
  commentAPI: {
    getList: async () => ({ data: [{ id: 2, user_id: 1, content: 'Existing discussion' }] }),
    create: async (_id, data) => ({ data: { id: 3, user_id: 1, ...data } }),
    delete: async () => ({}),
  },
  aiAPI: {},
};
const stubs = Object.fromEntries(['Alert', 'Avatar', 'Button', 'ConfigProvider', 'Modal', 'Popconfirm', 'Spin', 'Tag'].map(x => [x, x]));
stubs.Image = { PreviewGroup: 'PreviewGroup' };
stubs.Input = { TextArea: 'TextArea' };
const moduleObject = { exports: {} };
const source = fs.readFileSync(path.join(root, 'client/src/pages/DetailPage.tsx'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, {
  module: moduleObject, exports: moduleObject.exports,
  require(name) {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (name === 'antd') return stubs;
    if (name === '@ant-design/icons') return new Proxy({}, { get: (_, key) => String(key) });
    if (name === 'react-router-dom') return { useParams: () => ({ id: '7' }), useNavigate: () => () => {} };
    if (name === 'react-markdown') return 'Markdown';
    if (name === 'dayjs') return () => ({ isValid: () => true, format: () => '2026-12-05' });
    if (name === 'axios') return { isAxiosError: () => false };
    if (name.endsWith('services/api')) return api;
    if (name.endsWith('components/Attachments')) return { isImageAtt: () => false, isPdfAtt: () => false };
    if (name.endsWith('.css')) return {};
    throw new Error('Unexpected import ' + name);
  },
  navigator: {}, window: { location: { origin: 'http://127.0.0.1:5173' } }, URL, console,
});
(async () => {
  let changes = 0;
  const outerProps = { user: { id: 1, role: 'user' }, modal: true, onProjectChange: () => { changes++; } };
  const outer = render(moduleObject.exports.default, outerProps);
  const component = outer.tree.type, props = outer.tree.props;
  const h = render(component, props);
  await effects(h); render(component, props, h); await effects(h);
  await one(h, x => x.props.onClick?.name === 'handleLike').props.onClick();
  assert.equal(changes, 1, 'successful like must invalidate collection statistics');
  one(h, x => x.type === 'TextArea').props.onChange({ target: { value: 'New discussion' } });
  render(component, props, h);
  one(h, x => x.type === 'form').props.onSubmit({ preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(changes, 2, 'successful discussion creation must invalidate collection');
  render(component, props, h);
  const deleteButtons = nodes(h.tree, x => x.type === 'Popconfirm' && x.props.title === '确定删除这条讨论？');
  await deleteButtons[0].props.onConfirm();
  assert.equal(changes, 3, 'successful discussion deletion must invalidate collection');
  await one(h, x => x.props['aria-label'] === '复制项目直达链接').props.onClick();
  render(component, props, h);
  let focused = false;
  const share = one(h, x => x.props['aria-label'] === '复制项目直达链接');
  assert(share.props.ref, 'share button needs a persistent focus target');
  share.props.ref.current = { focus() { focused = true; } };
  one(h, x => x.props['aria-label'] === '收起手动复制链接').props.onClick();
  assert(focused, 'closing manual-share field must restore focus to Share');
  render(component, props, h);
  assert.equal(nodes(h.tree, x => x.props['aria-label'] === '收起手动复制链接').length, 0);
  console.log('PASS: reader mutation invalidation and share fallback focus (component handler unit checks; not browser E2E).');
})().catch(error => { console.error(error); process.exitCode = 1; });
