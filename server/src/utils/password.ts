import { config } from '../config';

export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string') return '密码格式无效';
  if (Buffer.byteLength(password, 'utf8') > 72) return '密码最多 72 个 UTF-8 字节';
  if (!password || password.length < config.minPasswordLength) {
    return `密码至少 ${config.minPasswordLength} 位`;
  }
  return null;
}
