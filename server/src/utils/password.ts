import { config } from '../config';

export function validatePassword(password: string): string | null {
  if (!password || password.length < config.minPasswordLength) {
    return `密码至少 ${config.minPasswordLength} 位`;
  }
  return null;
}
