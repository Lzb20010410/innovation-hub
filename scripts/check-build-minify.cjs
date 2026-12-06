// 真实生产构建检查：esbuild 只在单次载荷 >1MB 时才写随机名临时文件，
// 该临时文件会被本机安全软件瞬时占用，导致删除被拒（构建失败）甚至长时间卡住。
// 压缩改用 terser 后 esbuild 不再收到大载荷，构建期间不应再出现任何 esbuild-* 临时文件。
// 注意：必须用异步 spawn，spawnSync 会阻塞事件循环使 fs.watch 收不到事件（假通过）。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const clientDir = path.resolve(__dirname, '..', 'client');

function npmCommand(args) {
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  return { executable: process.execPath, args: [npmCli, ...args] };
}

function runBuild() {
  const { executable, args } = npmCommand(['run', 'build']);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: clientDir });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, output }));
  });
}

test('生产构建不再产生 esbuild 临时文件，且产物确实被压缩', async () => {
  const tmp = os.tmpdir();
  const before = new Set(fs.readdirSync(tmp).filter(name => name.startsWith('esbuild-')));
  const seen = new Set();
  const watcher = fs.watch(tmp, (event, filename) => {
    if (filename && filename.startsWith('esbuild-') && !before.has(filename)) seen.add(filename);
  });
  let result;
  try { result = await runBuild(); } finally { watcher.close(); }
  assert.equal(result.code, 0, `构建必须成功：${result.output.slice(-2000)}`);
  assert.deepEqual([...seen], [], `esbuild 不应再走 >1MB 临时文件路径，实际出现：${[...seen].join(', ')}`);

  const assetsDir = path.join(clientDir, 'dist', 'assets');
  const sizes = fs.readdirSync(assetsDir).filter(name => name.endsWith('.js'))
    .map(name => fs.statSync(path.join(assetsDir, name)).size);
  assert(sizes.length > 0, '必须产出 JS 资源');
  const largest = Math.max(...sizes);
  assert(largest < 900000, `最大 JS 产物必须是压缩后的体积（未压缩公共包约 1.43MB），实际 ${largest} 字节`);
});