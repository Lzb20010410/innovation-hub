const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

// better-sqlite3 的预编译二进制按 NAPI 10 构建：Node 20（napi 9）能加载模块，但一调用就
// 访问冲突（0xC0000005），且没有任何 JS 报错。所有运行入口的门槛都不得低于该依赖的下限。
function requiredMajor() {
  const { engines } = require(path.join(root, 'server/node_modules/better-sqlite3/package.json'));
  const match = />=\s*(\d+)/.exec(engines.node);
  assert.ok(match, `better-sqlite3 engines.node 应声明主版本下限，实际为 ${engines.node}`);
  return Number(match[1]);
}

test('启动脚本的 Node 门槛不低于原生依赖要求', () => {
  const required = requiredMajor();
  const bat = read('启动.bat');
  const gate = />=(\d+)\?0:1/.exec(bat);
  assert.ok(gate, '启动.bat 应有 Node 主版本门槛判定');
  assert.ok(Number(gate[1]) >= required, `启动.bat 门槛 ${gate[1]} 低于 better-sqlite3 要求的 ${required}`);
  assert.ok(bat.includes(`Node.js ${required}+`), `启动.bat 的提示文案应写明 ${required}+`);
});

test('启动脚本的暂停判定能覆盖原生崩溃的负退出码', () => {
  const bat = read('启动.bat');
  // cmd 的 if errorlevel 1 判“>=1”，0xC0000005 会变成 -1073741819 而不触发暂停，窗口静默关闭。
  assert.match(bat, /if not "%\w+%"=="0"/, '启动.bat 应按字符串比较退出码，使负数也能暂停');
});

test('启动器把非零退出码归一化，避免负数绕过暂停', () => {
  const { normalizeExitCode } = require('./start-windows.cjs');
  assert.equal(normalizeExitCode(0), 0);
  assert.equal(normalizeExitCode(1), 1);
  assert.equal(normalizeExitCode(-1073741819), 1, '原生访问冲突应归一化为 1');
  assert.equal(normalizeExitCode(3221225477), 1);
  assert.equal(normalizeExitCode(null), 1, '被信号结束（code 为 null）不能当成成功');
});

test('Docker 运行与构建阶段的基础镜像不低于依赖要求', () => {
  const required = requiredMajor();
  const images = [...read('Dockerfile').matchAll(/FROM node:(\d+)/g)].map((m) => Number(m[1]));
  assert.ok(images.length >= 2, 'Dockerfile 应含构建与运行两个阶段');
  for (const major of images) assert.ok(major >= required, `Dockerfile 基础镜像 node:${major} 低于 ${required}`);
});

test('CI 使用的 Node 版本不低于依赖要求', () => {
  const required = requiredMajor();
  const match = /node-version:\s*'(\d+)'/.exec(read('.github/workflows/ci.yml'));
  assert.ok(match, 'ci.yml 应固定 node-version');
  assert.ok(Number(match[1]) >= required, `CI Node ${match[1]} 低于 ${required}`);
});

test('服务器初始化脚本安装的 Node 不低于依赖要求', () => {
  const required = requiredMajor();
  const setup = read('scripts/setup.sh');
  // 只认真正写入 apt 源的那一行，注释里提到的旧版本号不算。
  const match = /deb\.nodesource\.com\/node_(\d+)\.x/.exec(setup);
  assert.ok(match, 'setup.sh 应指定 NodeSource 源版本');
  assert.ok(Number(match[1]) >= required, `setup.sh 安装 node_${match[1]}.x 低于 ${required}`);
});

test('服务器初始化脚本接受任何不低于门槛的已装 Node', () => {
  const required = requiredMajor();
  const setup = read('scripts/setup.sh');
  // 旧写法 grep '^v20\.' 会把已装 Node 24 的机器判成不合格并重装，门槛必须是“>=”而非精确匹配。
  const gate = new RegExp(`-ge\\s+${required}\\b`).exec(setup);
  assert.ok(gate, `setup.sh 应以主版本 >= ${required} 判定已装 Node`);
  assert.doesNotMatch(setup, /grep -qE '\^v\d+\\\.'/, 'setup.sh 不应把已装 Node 钉死在某个主版本');
});

test('server 声明 engines，安装时即可告警版本不符', () => {
  const required = requiredMajor();
  const { engines } = JSON.parse(read('server/package.json'));
  assert.ok(engines && engines.node, 'server/package.json 应声明 engines.node');
  const match = />=\s*(\d+)/.exec(engines.node);
  assert.ok(match && Number(match[1]) >= required, `server engines.node 应不低于 ${required}`);
});

test('README 的快速开始门槛与依赖要求一致', () => {
  const required = requiredMajor();
  assert.ok(read('README.md').includes(`需 ${required}+`), `README 应写明需 ${required}+`);
});

test('脚本换行符被钉死，不随本机 autocrlf 漂移', () => {
  // cmd 解析 LF-only 的 bat 会错行（含中文时尤其明显）；bash 遇到 CRLF 的 .sh 会报 $'\r' 错。
  // 只靠 core.autocrlf 不够：设为 input/false 的机器 clone 出来就是错的换行符。
  const attrs = read('.gitattributes');
  assert.match(attrs, /^\*\.bat\s+text\s+eol=crlf\s*$/m, '.gitattributes 应把 .bat 钉为 CRLF');
  assert.match(attrs, /^\*\.sh\s+text\s+eol=lf\s*$/m, '.gitattributes 应把 .sh 钉为 LF');
});