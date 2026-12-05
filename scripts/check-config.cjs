const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../server/node_modules/typescript');

// Execute the real module with a fresh synthetic environment; no dotenv or server imports.
const filename = path.resolve(__dirname, '../server/src/config.ts');
const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  fileName: filename,
});
const script = new vm.Script(`${outputText}\nexports.validateProductionConfig();`, { filename });
const production = {
  NODE_ENV: 'production',
  JWT_SECRET: 'Fixture-jwt-secret-only-for-tests-729!',
  ADMIN_INITIAL_PASSWORD: 'Fixture-password-729!',
};

function runConfig(env = {}) {
  const exports = {};
  const errors = [];
  const exitSignal = new Error('isolated process exit');
  let exitCode = 0;
  try {
    script.runInNewContext({
      exports,
      Buffer,
      process: {
        env: Object.assign(Object.create(null), env),
        argv: [],
        exit(code) {
          exitCode = code;
          throw exitSignal;
        },
      },
      console: { error: (...args) => errors.push(args.join(' ')) },
    }, { timeout: 1000 });
  } catch (error) {
    if (error !== exitSignal) throw error;
  }
  return { config: exports.config, exitCode, errors };
}

function accepts(env) {
  const result = runConfig(env);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.errors, []);
  return result.config;
}

function rejects(env, field) {
  const result = runConfig(env);
  assert.equal(result.exitCode, 1, `${field} must stop startup`);
  assert.ok(result.errors.some(message => message.includes(field)), 'error must identify the setting');
  return result.errors.join('\n');
}

test('isolated development defaults remain usable without production secrets', () => {
  const config = accepts({});
  assert.equal(config.nodeEnv, 'development');
  assert.equal(config.minPasswordLength, 8);
  assert.equal(config.jwtSecret, 'innovation-hub-secret');
  assert.equal(config.adminInitialPassword, 'admin123');
});

for (const nodeEnv of ['development', 'test', 'production']) {
  for (const value of ['', ' ', '8abc', 'NaN', 'Infinity', '8.5', '8.0', '1e1', '0x10', '+8', '-8', ' 8', '8 ', '8\n', '8\r\n', '８', '0', '7', '73', '9007199254740993']) {
    test(`${nodeEnv} rejects invalid MIN_PASSWORD_LENGTH ${JSON.stringify(value)}`, () => {
      rejects({ ...production, NODE_ENV: nodeEnv, MIN_PASSWORD_LENGTH: value }, 'MIN_PASSWORD_LENGTH');
    });
  }
  for (const [value, expected] of [[undefined, 8], ['8', 8], ['08', 8], ['12', 12], ['72', 72]]) {
    test(`${nodeEnv} accepts decimal MIN_PASSWORD_LENGTH ${JSON.stringify(value)}`, () => {
      const config = accepts({
        ...production,
        NODE_ENV: nodeEnv,
        MIN_PASSWORD_LENGTH: value,
        ADMIN_INITIAL_PASSWORD: 'A'.repeat(72),
      });
      assert.equal(config.minPasswordLength, expected);
    });
  }
}

test('default environment also validates MIN_PASSWORD_LENGTH', () => {
  rejects({ MIN_PASSWORD_LENGTH: '8abc' }, 'MIN_PASSWORD_LENGTH');
});

const invalidJwt = [
  ['missing', undefined],
  ['empty', ''],
  ['spaces', ' '.repeat(32)],
  ['mixed whitespace', ' \t\n'.repeat(16)],
  ['default', 'innovation-hub-secret'],
  ['padded default', `  innovation-hub-secret${' '.repeat(32)}`],
  ['31 characters', 'J'.repeat(31)],
  ['padded short value', ` ${'J'.repeat(31)} `],
  ['example placeholder', '请替换为随机字符串'],
  ['padded example placeholder', `请替换为随机字符串${' '.repeat(32)}`],
  ['template instruction', '请替换为随机字符串-'.repeat(4)],
];
for (const [name, value] of invalidJwt) {
  test(`production rejects JWT_SECRET: ${name}`, () => {
    rejects({ ...production, JWT_SECRET: value }, 'JWT_SECRET');
  });
}

test('production accepts a 32-character JWT without changing it', () => {
  const value = 'J'.repeat(32);
  assert.equal(accepts({ ...production, JWT_SECRET: value }).jwtSecret, value);
});

const invalidPasswords = [
  ['missing', undefined],
  ['empty', ''],
  ['whitespace', ' '.repeat(12)],
  ['default', 'admin123'],
  ['padded default', ' admin123 '],
  ['short', 'Abc123!'],
  ['password placeholder', '请设置强密码'],
  ['padded password placeholder', '  请设置强密码  '],
  ['JWT placeholder', '请替换为随机字符串'],
  ['template instruction', '请设置强密码-用于管理员'],
  ['73 ASCII bytes', 'A'.repeat(73)],
  ['75 UTF-8 bytes', '密'.repeat(25)],
  ['73 mixed UTF-8 bytes', `${'密'.repeat(23)}Ab1!`],
  ['76 UTF-8 bytes with surrogate pairs', '\u{1f510}'.repeat(19)],
];
for (const [name, value] of invalidPasswords) {
  test(`production rejects ADMIN_INITIAL_PASSWORD: ${name}`, () => {
    rejects({ ...production, ADMIN_INITIAL_PASSWORD: value }, 'ADMIN_INITIAL_PASSWORD');
  });
}

test('production enforces the configured minimum for the initial password', () => {
  rejects({ ...production, MIN_PASSWORD_LENGTH: '12', ADMIN_INITIAL_PASSWORD: 'Abc1234567!' }, 'ADMIN_INITIAL_PASSWORD');
  accepts({ ...production, MIN_PASSWORD_LENGTH: '12', ADMIN_INITIAL_PASSWORD: 'Abc12345678!' });
});

for (const [name, value] of [
  ['8-character lower boundary', 'Abc1234!'],
  ['72 ASCII bytes', 'A'.repeat(72)],
  ['72 UTF-8 bytes', '密'.repeat(24)],
  ['72 mixed UTF-8 bytes', `${'密'.repeat(23)}A1!`],
  ['72 UTF-8 bytes with surrogate pairs', '\u{1f510}'.repeat(18)],
  ['non-template Chinese', '星河照亮远山夜色2026!'],
  ['significant whitespace', '  Star-river-2026!  '],
]) {
  test(`production accepts initial password: ${name}`, () => {
    assert.equal(accepts({ ...production, ADMIN_INITIAL_PASSWORD: value }).adminInitialPassword, value);
  });
}

test('production still requires initial credentials when demo seeding is disabled', () => {
  rejects({ ...production, SEED_DEMO_DATA: 'false', ADMIN_INITIAL_PASSWORD: undefined }, 'ADMIN_INITIAL_PASSWORD');
});

test('nonproduction environments do not require production secrets', () => {
  for (const nodeEnv of ['development', 'test']) {
    accepts({ NODE_ENV: nodeEnv });
    accepts({ NODE_ENV: nodeEnv, JWT_SECRET: '请替换为随机字符串', ADMIN_INITIAL_PASSWORD: 'admin123' });
  }
});

test('validation errors are fixed messages and never contain supplied secrets', () => {
  for (const [field, values] of [
    ['MIN_PASSWORD_LENGTH', ['Private-invalid-length-A', 'Private-invalid-length-B']],
    ['JWT_SECRET', ['Private-short-jwt-A', 'Private-short-jwt-B']],
    ['ADMIN_INITIAL_PASSWORD', ['Private-long-password-A'.repeat(4), 'Private-long-password-B'.repeat(4)]],
  ]) {
    const messages = values.map(value => {
      const env = { ...production, [field]: value };
      const message = rejects(env, field);
      for (const secret of [env.JWT_SECRET, env.ADMIN_INITIAL_PASSWORD, value]) {
        assert.equal(message.includes(secret), false, 'errors must not expose supplied values');
      }
      return message;
    });
    assert.equal(messages[0], messages[1]);
  }
});
