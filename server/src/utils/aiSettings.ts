import { queryOne, run } from '../models/database';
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
  const apiKey = getSetting('ai_api_key') ?? aiConfig.apiKey;
  const baseUrl = (getSetting('ai_base_url') ?? aiConfig.baseUrl).replace(/\/$/, '');
  const model = getSetting('ai_model') ?? 'gpt-3.5-turbo';
  const hasValidKey = !!apiKey && apiKey !== PLACEHOLDER_KEY;
  return { enabled, apiKey, baseUrl, model, hasValidKey, isRealAI: enabled && hasValidKey };
}

export interface AIConfigInput {
  enabled?: boolean;
  apiKey?: string; // 传入空字符串表示"保持不变"（由调用方先行过滤）
  baseUrl?: string;
  model?: string;
}

/** 保存 AI 配置（仅更新传入的字段） */
export function saveAIConfig(input: AIConfigInput): void {
  if (input.enabled !== undefined) setSetting('ai_enabled', input.enabled ? 'true' : 'false');
  if (input.apiKey !== undefined) setSetting('ai_api_key', input.apiKey.trim());
  if (input.baseUrl !== undefined) setSetting('ai_base_url', input.baseUrl.trim());
  if (input.model !== undefined) setSetting('ai_model', input.model.trim());
}

/** 脱敏后的密钥预览：仅保留末 4 位，用于前端展示（完整密钥永不回传浏览器） */
export function maskedKeyPreview(apiKey: string): string {
  if (!apiKey || apiKey === PLACEHOLDER_KEY) return '';
  return `••••••${apiKey.slice(-4)}`;
}
