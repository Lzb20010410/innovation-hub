const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { createRequire } = require('node:module');
const { spawn } = require('node:child_process');

const project = path.resolve(__dirname, '..');
const dependency = createRequire(path.join(project, 'server/package.json'));
const ts = dependency('typescript');

function createFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'innovation-hub-test-'));
  const serverDir = path.join(root, 'server');
  const dist = path.join(serverDir, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.symlinkSync(path.join(project, 'server/node_modules'), path.join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  function compile(source, destination) {
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      const input = path.join(source, entry.name);
      if (entry.isDirectory()) {
        const output = path.join(destination, entry.name);
        fs.mkdirSync(output, { recursive: true });
        compile(input, output);
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        const code = ts.transpileModule(fs.readFileSync(input, 'utf8'), {
          compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
        }).outputText;
        fs.writeFileSync(path.join(destination, entry.name.replace(/\.ts$/, '.js')), code);
      }
    }
  }
  compile(path.join(project, 'server/src'), dist);
  const previousDataDir = process.env.DATA_DIR;
  process.env.DATA_DIR = path.join(serverDir, 'data');
  let database;
  try { database = require(path.join(dist, 'models/database.js')); }
  finally {
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
  }
  let child;
  return {
    root, serverDir, dist, database, dependency,
    load(relativePath) { return require(path.join(dist, relativePath)); },
    async start() {
      const probe = net.createServer();
      await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
      const port = probe.address().port;
      await new Promise(resolve => probe.close(resolve));
      child = spawn(process.execPath, [path.join(dist, 'index.js')], {
        cwd: serverDir,
        env: { ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), JWT_SECRET: 'isolated-test-secret-not-for-real-use', ALLOW_REGISTRATION: 'false', SEED_DEMO_DATA: 'false', OPENAI_API_KEY: '', DATA_DIR: path.join(serverDir, 'data') },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Test server did not start: ${output}`)), 15000);
        child.once('error', error => { clearTimeout(timeout); reject(error); });
        child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Test server exited (${code}): ${output}`)); });
        child.stderr.on('data', data => { output = (output + data).slice(-8000); });
        child.stdout.on('data', data => {
          output = (output + data).slice(-8000);
          if (output.includes(`http://127.0.0.1:${port}`)) { clearTimeout(timeout); resolve(); }
        });
      });
      return `http://127.0.0.1:${port}`;
    },
    async cleanup() {
      if (child && child.exitCode === null && child.signalCode === null) {
        await new Promise(resolve => { child.once('exit', resolve); child.kill(); });
      }
      if (database.closeDatabase) database.closeDatabase();
      else { try { database.getDb()?.close(); } catch {} }
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

module.exports = { createFixture };
