const DEFAULT_JWT_SECRET = 'innovation-hub-secret';
const TEMPLATE_PLACEHOLDERS = ['请设置强密码', '请替换为随机字符串'];
const minPasswordLength = process.env.MIN_PASSWORD_LENGTH ?? '8';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`❌ 生产环境必须配置环境变量: ${name}`);
    console.error(`   请在 server/.env 中设置该值（参考 .env.example）`);
    process.exit(1);
  }
  return value;
}

/**
 * 静默读取 OPENAI_API_KEY / OPENAI_BASE_URL（来自 process.env）。
 * 这两个变量是可选的，且在 config.ts 加载前无需做任何解析，
 * 故 ai.ts 直接通过本模块读取，避免散落的 process.env 访问。
 */
export const aiConfig = {
  apiKey: process.env.OPENAI_API_KEY || '',
  baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
};

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: parseInt(process.env.PORT || '3001', 10),
  /** 监听地址：内网可直接 0.0.0.0；云服务器建议 127.0.0.1 仅经 Nginx 反代 */
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: process.env.JWT_SECRET || DEFAULT_JWT_SECRET,
  /** 公司内部使用默认关闭公开注册，由管理员创建账号 */
  allowRegistration: process.env.ALLOW_REGISTRATION === 'true',
  corsOrigins: (process.env.CORS_ORIGIN || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean),
  seedDemoData: process.env.SEED_DEMO_DATA === 'true' || process.argv.includes('--demo'),
  adminInitialPassword: process.env.ADMIN_INITIAL_PASSWORD || 'admin123',
  minPasswordLength: Number(minPasswordLength),
  /** 请求体大小上限（上传 Excel/base64 封面等），默认 10mb */
  bodyLimit: process.env.BODY_LIMIT || '10mb',
};

export function validateProductionConfig(): void {
  if (!minPasswordLength || /\D/.test(minPasswordLength)
    || !Number.isInteger(config.minPasswordLength)
    || config.minPasswordLength < 8 || config.minPasswordLength > 72) {
    console.error('MIN_PASSWORD_LENGTH 必须是 8..72 范围内的完整十进制整数');
    process.exit(1);
  }
  if (!config.isProduction) return;

  const jwt = process.env.JWT_SECRET;
  if (!jwt || jwt.trim().length < 32 || jwt.trim() === DEFAULT_JWT_SECRET
    || TEMPLATE_PLACEHOLDERS.some(value => jwt.includes(value))) {
    console.error('生产环境必须设置 JWT_SECRET（至少 32 位随机字符串，不可使用默认值或模板占位值）');
    process.exit(1);
  }

  const adminPwd = process.env.ADMIN_INITIAL_PASSWORD;
  if (!adminPwd || !adminPwd.trim() || adminPwd.trim() === 'admin123'
    || TEMPLATE_PLACEHOLDERS.some(value => adminPwd.includes(value))
    || adminPwd.length < config.minPasswordLength || Buffer.byteLength(adminPwd, 'utf8') > 72) {
    console.error('生产环境必须设置 ADMIN_INITIAL_PASSWORD（满足 MIN_PASSWORD_LENGTH 且不超过 72 UTF-8 字节，不可使用默认值或模板占位值）');
    process.exit(1);
  }
}

/** 仅在生产环境断言某变量已配置（用于按需校验，如 OPENAI_API_KEY）。 */
export function requireEnvInProduction(name: string): string | undefined {
  if (!config.isProduction) return process.env[name];
  return requiredEnv(name);
}