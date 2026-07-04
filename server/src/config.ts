const DEFAULT_JWT_SECRET = 'innovation-hub-secret';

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
  minPasswordLength: parseInt(process.env.MIN_PASSWORD_LENGTH || '8', 10),
  /** 请求体大小上限（上传 Excel/base64 封面等），默认 10mb */
  bodyLimit: process.env.BODY_LIMIT || '10mb',
};

export function validateProductionConfig(): void {
  if (!config.isProduction) return;

  // JWT_SECRET：必须显式设置且至少 32 位
  const jwt = process.env.JWT_SECRET;
  if (!jwt || jwt === DEFAULT_JWT_SECRET || jwt.length < 32) {
    console.error('❌ 生产环境必须设置 JWT_SECRET（至少 32 位随机字符串）');
    console.error('   示例: openssl rand -base64 48');
    process.exit(1);
  }

  // ADMIN_INITIAL_PASSWORD：必须显式设置且不等于弱密码默认值
  const adminPwd = process.env.ADMIN_INITIAL_PASSWORD;
  if (!adminPwd || adminPwd === 'admin123') {
    console.error('❌ 生产环境必须设置 ADMIN_INITIAL_PASSWORD（首次登录管理员用，强密码）');
    console.error('   首次 seed 后请立即登录修改密码');
    process.exit(1);
  }

  // NODE_ENV 过去由环境变量传入；若遗忘 PORT 等使用默认值也给出提示
  if (adminPwd.length < 8) {
    console.error('❌ ADMIN_INITIAL_PASSWORD 至少 8 位');
    process.exit(1);
  }
}

/** 仅在生产环境断言某变量已配置（用于按需校验，如 OPENAI_API_KEY）。 */
export function requireEnvInProduction(name: string): string | undefined {
  if (!config.isProduction) return process.env[name];
  return requiredEnv(name);
}