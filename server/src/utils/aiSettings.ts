import { queryOne, run, transaction } from '../models/database';
import { aiConfig } from '../config';

/**
 * AI 配置存取：数据库 settings 表优先，.env 作为初始值兜底。
 * 运行时在管理后台修改后立即生效、重启不丢。
 */

export interface EffectiveAIConfig {
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  /** 是否配置了有效密钥（非空且非占位符） */
  hasValidKey: boolean;
  /** 当前是否走真实大模型（启用 + 有效密钥） */
  isRealAI: boolean;
}

const PLACEHOLDER_KEY = 'your-openai-api-key-here';

function getSetting(key: string): string | undefined {
  return queryOne('SELECT value FROM settings WHERE key = ?', [key])?.value;
}

function setSetting(key: string, value: string): void {
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
}

/** 读取当前生效的 AI 配置 */
export function getAIConfig(): EffectiveAIConfig {
  const enabled = (getSetting('ai_enabled') ?? 'true') === 'true';
  const apiKey = (getSetting('ai_api_key') ?? aiConfig.apiKey).trim();
  const baseUrl = (getSetting('ai_base_url') ?? aiConfig.baseUrl).trim().replace(/\/+$/, '');
  const model = (getSetting('ai_model') ?? 'gpt-3.5-turbo').trim();
  const hasValidKey = !!apiKey && apiKey !== PLACEHOLDER_KEY;
  return { enabled, apiKey, baseUrl, model, hasValidKey, isRealAI: enabled && hasValidKey };
}

export interface AIConfigInput {
  enabled?: boolean;
  apiKey?: string; // 空字符串清除密钥；“保持不变”的空输入由调用方先行过滤。
  baseUrl?: string;
  model?: string;
}

/** 保存 AI 配置：先校验全部字段，再原子更新；未传入的字段保持不变。 */
export function saveAIConfig(input: AIConfigInput): void {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('AI 配置无效');
  const updates: [string, string][] = [];
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') throw new TypeError('AI 启用状态无效');
    updates.push(['ai_enabled', input.enabled ? 'true' : 'false']);
  }
  for (const [field, limit] of [['apiKey', 4096], ['baseUrl', 2048], ['model', 200]] as const) {
    const value = input[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > limit || /[\r\n\x00-\x1f\x7f]/.test(value)) {
      throw new TypeError('AI 配置字段无效');
    }
    let normalized = value.trim();
    if (field !== 'apiKey' && !normalized) throw new TypeError('AI 配置字段不能为空');
    if (field === 'baseUrl') {
      let url: URL;
      try { url = new URL(normalized); } catch { throw new TypeError('AI 接口地址无效'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new TypeError('AI 接口地址必须为不含凭据、查询参数或片段的 HTTP(S) 地址');
      }
      normalized = normalized.replace(/\/+$/, '');
    }
    updates.push([field === 'apiKey' ? 'ai_api_key' : field === 'baseUrl' ? 'ai_base_url' : 'ai_model', normalized]);
  }
  if (updates.length) transaction(() => {
    for (const [key, value] of updates) setSetting(key, value);
  });
}

/** 脱敏后的密钥预览：仅保留末 4 位，用于前端展示（完整密钥永不回传浏览器） */
export function maskedKeyPreview(apiKey: string): string {
  if (!apiKey || apiKey === PLACEHOLDER_KEY) return '';
  return `••••••${apiKey.slice(-4)}`;
}
