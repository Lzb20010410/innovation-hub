const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { createFixture } = require('./test-server.cjs');
const project = path.resolve(__dirname, '..');
const client = createRequire(path.join(project, 'client/package.json'));
const fixture = createFixture();
let vite;
async function stop() {
  await vite?.close();
  await fixture.cleanup();
}
(async () => {
  const { createServer } = await import(pathToFileURL(client.resolve('vite')));
  const react = (await import(pathToFileURL(client.resolve('@vitejs/plugin-react')))).default;
  await fixture.database.initDatabase();
  const hash = fixture.dependency('bcryptjs').hashSync('Preview-fixture-729!', 4);
  for (const [id, username, role] of [[1, 'preview-admin', 'admin'], [2, 'preview-author', 'user'], [3, 'preview-reviewer', 'reviewer']]) {
    fixture.database.run('INSERT INTO users (id,username,password,display_name,role) VALUES (?,?,?,?,?)', [id, username, hash, username, role]);
  }
  for (let i = 1; i <= 15; i++) {
    fixture.database.run('INSERT INTO innovations (title,summary,content,category,author_id,status,source_type,competition_year,team_members,implementation_status) VALUES (?,?,?,?,?,?,?,?,?,?)', [`隔离演示项目 ${i}`, '仅用于本机界面验证，不包含真实公司资料。', '## 演示方案\n\n这是合成测试正文，用来检查阅读、收藏、编辑和审核。', '技术创新', 2, i <= 13 ? 'approved' : 'pending', 'competition', 2023, '演示团队', 'pilot']);
  }
  fixture.database.run('INSERT INTO settings (key,value) VALUES (?,?)', ['ai_enabled', 'false']);
  fixture.database.closeDatabase();
  const origin = await fixture.start();
  vite = await createServer({ configFile: false, root: path.join(project, 'client'), envDir: fixture.root, plugins: [react()], server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy: { '/api': { target: origin, changeOrigin: true }, '/uploads': { target: origin, changeOrigin: true } } } });
  await vite.listen();
  console.log('ISOLATED_PREVIEW http://127.0.0.1:5174');
  console.log('Synthetic accounts: preview-admin / preview-author / preview-reviewer; password: Preview-fixture-729!');
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop().then(() => process.exit(0)));
})().catch(async error => { console.error(error); await stop(); process.exitCode = 1; });
