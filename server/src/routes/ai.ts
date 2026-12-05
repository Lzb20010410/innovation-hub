import { Router, Response } from 'express';
import { createHmac } from 'crypto';
import { config } from '../config';
import { AuthRequest, authenticateToken } from '../middleware/auth';
import { run } from '../models/database';
import { getAIConfig } from '../utils/aiSettings';
import { readableProject } from '../utils/projectAccess';

const router = Router();

const MAX_OUTPUT_LENGTH = 20000;
const MAX_UPSTREAM_BYTES = 256 * 1024;
const PROJECT_LIMITS = { title: 200, summary: 1000, content: 50000, category: 100 } as const;

class AIError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

function invalidInput(): never {
  throw new AIError(400, 'AI_INVALID_INPUT', 'AI 请求字段类型、内容或长度无效');
}

function requestBody(req: AuthRequest): Record<string, unknown> {
  // Analysis has no required body fields; existing callers may omit the body.
  const body = req.body === undefined ? {} : req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalidInput();
  if (body.allowExternal !== undefined && typeof body.allowExternal !== 'boolean') invalidInput();
  return body;
}

function textField(body: Record<string, unknown>, field: string, limit: number): string {
  const value = body[field];
  if (typeof value !== 'string' || !value.trim() || value.length > limit) invalidInput();
  return value.trim();
}

function projectText(body: Record<string, unknown>): string {
  const title = textField(body, 'title', PROJECT_LIMITS.title);
  const summary = textField(body, 'summary', PROJECT_LIMITS.summary);
  const content = textField(body, 'content', PROJECT_LIMITS.content);
  const category = textField(body, 'category', PROJECT_LIMITS.category);
  return `标题：${title}\n摘要：${summary}\n分类：${category}\n内容：${content}`;
}

function respondError(res: Response, error: unknown): void {
  if (error instanceof AIError) res.status(error.status).json({ error: error.message, code: error.code });
  else res.status(500).json({ error: 'AI 请求处理失败，请稍后重试', code: 'AI_INTERNAL_ERROR' });
}

function upstreamError(): AIError {
  return new AIError(502, 'AI_UPSTREAM_ERROR', 'AI 服务暂时不可用或返回了无效内容，请稍后重试');
}

interface AIResult {
  text: string;
  mode: 'real' | 'local';
  demo: boolean;
  generatedAt: string;
  model?: string;
}

function configurationId(cfg: ReturnType<typeof getAIConfig>): string {
  return createHmac('sha256', config.jwtSecret).update(JSON.stringify([cfg.baseUrl, cfg.model, cfg.apiKey, cfg.enabled])).digest('hex');
}

function result(text: string, mode: AIResult['mode']): AIResult {
  return { text, mode, demo: mode === 'local', generatedAt: new Date().toISOString() };
}

/** No outbound call without explicit per-request consent; failures never become demos. */
async function callAI(
  prompt: string,
  systemPrompt: string,
  localTemplate: (content: string) => string,
  allowExternal: unknown,
  configuration: unknown
): Promise<AIResult> {
  const cfg = getAIConfig();
  if (!cfg.enabled) throw new AIError(403, 'AI_DISABLED', 'AI 功能当前未启用，请联系管理员');
  if (!cfg.isRealAI) return result(`> 本地模板（演示，非模型生成），仅供参考。\n\n${localTemplate(prompt)}`, 'local');
  if (allowExternal !== true) {
    throw new AIError(409, 'AI_EXTERNAL_CONSENT_REQUIRED', '需明确确认将本次输入发送至配置的外部 AI 服务');
  }

  if (typeof configuration !== 'string' || configuration !== configurationId(cfg)) {
    throw new AIError(409, 'AI_CONFIGURATION_CHANGED', 'AI 接收方或模型配置已变化，请重新核对并确认后再发送');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const url = new URL(cfg.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw upstreamError();
    const response = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }], temperature: 0.7, max_tokens: 1500 }),
      signal: controller.signal,
      redirect: 'error',
    });
    if (!response.ok || !response.body) throw upstreamError();
    // Bound both the wire response and the selected output; the deadline covers body reads too.
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_UPSTREAM_BYTES) throw upstreamError();
      chunks.push(Buffer.from(value));
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim() || content.length > MAX_OUTPUT_LENGTH) throw upstreamError();
    return { ...result(content.trim(), 'real'), model: cfg.model };
  } catch {
    if (controller.signal.aborted) throw new AIError(504, 'AI_TIMEOUT', 'AI 服务响应超时，请稍后重试');
    throw upstreamError();
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function analysisProject(req: AuthRequest, res: Response): any | null {
  const project = readableProject(req.params.id, req, res);
  if (!project) return null;
  if (project.author_id !== req.user!.id && !['admin', 'reviewer'].includes(req.user!.role)) {
    res.status(403).json({ error: '仅作者、评审员或管理员可以生成项目分析' });
    return null;
  }
  return project;
}

function generateLocalSuggestion(content: string): string {
  const suggestions = [
    '**可行性分析建议**\n- 建议进一步量化预期收益，用数据支撑方案的可行性\n- 可以参考行业内类似案例，增加说服力\n- 建议明确实施时间表和里程碑节点',
    '**实施路径建议**\n- 建议分阶段实施：先试点、再推广\n- 需要明确所需资源（人力、资金、设备等）\n- 建议设立关键指标（KPI）来衡量效果',
    '**风险评估建议**\n- 建议补充风险评估章节，识别潜在风险\n- 需要制定应急预案和风险缓解措施\n- 建议评估对现有业务流程的影响',
    '**数据支撑建议**\n- 建议补充现状数据分析，用对比突出改进空间\n- 可以增加ROI（投资回报率）的初步估算\n- 建议收集同行业对标数据作为参考',
    '**协作建议**\n- 建议明确各部门的配合职责\n- 需要获取相关部门的前期反馈\n- 建议建立定期沟通机制，确保推进顺利',
  ];
  const index = content.length % suggestions.length;
  const base = suggestions[index];
  const extra = content.includes('流程')
    ? '\n\n**流程优化专项建议**\n- 建议先绘制现有流程图，识别瓶颈环节\n- 可以引入精益管理（Lean）方法论\n- 建议进行流程自动化的可行性评估'
    : content.includes('技术')
    ? '\n\n**技术方案专项建议**\n- 建议进行技术选型对比分析\n- 需要评估与现有系统的兼容性\n- 建议考虑技术方案的可扩展性和维护成本'
    : content.includes('产品')
    ? '\n\n**产品创新专项建议**\n- 建议进行用户需求调研和验证\n- 可以制作最小可行产品（MVP）进行测试\n- 建议分析市场竞争格局和差异化优势'
    : '\n\n**综合建议**\n- 建议与公司战略目标对齐，突出创新价值\n- 可以组织专家评审会议，收集多方意见\n- 建议撰写详细的项目计划书';
  return base + extra;
}

/** 本地模板：针对自由提问给出参考方向，不代表模型分析。 */
function generateLocalAnswer(question: string): string {
  const q = question;
  const pick = (arr: string[]) => arr[q.length % arr.length];
  let direction = '';
  if (/质检|质量|检测/.test(q)) direction = '**质检方向**\n- 基于机器视觉的外观缺陷自动检测\n- 质检数据数字化留痕与溯源\n- 抽样检测升级为全检智能化';
  else if (/能耗|节能|环保|碳/.test(q)) direction = '**节能环保方向**\n- 重点设备能耗实时监测与预警\n- 余热/余压回收利用\n- 分时用电与需量管理优化';
  else if (/审批|流程|报销|协同/.test(q)) direction = '**流程协同方向**\n- 跨部门审批并行会签\n- 高频流程线上化与无纸化\n- OCR/RPA 自动录入减少人工';
  else if (/仓储|库存|物流|供应链/.test(q)) direction = '**仓储供应链方向**\n- 库位智能调度与安全库存模型\n- 需求预测驱动的补货优化\n- 供应商协同与比价自动化';
  else if (/客服|客户|需求|产品/.test(q)) direction = '**客户与产品方向**\n- 客户反馈驱动的需求池管理\n- 智能知识库与自助服务门户\n- 用数据洞察挖掘产品改进点';
  else direction = pick([
    '**数字化方向**\n- 建设统一数据中台，打通数据孤岛\n- 关键业务指标实时看板\n- 移动端办公与巡检小程序',
    '**降本增效方向**\n- 识别重复性工作并自动化\n- 会议与流程精简\n- 设备预测性维护减少停机',
  ]);
  return `${direction}\n\n**下一步建议**\n- 选一个最痛的点先做小范围试点\n- 用可量化的指标验证成效\n- 形成数据后在本平台提交正式创新建议\n\n> 当前为本地演示模式；配置真实大模型后可获得更贴合的回答。`;
}

router.get('/status', authenticateToken, (_req: AuthRequest, res: Response) => {
  try {
    const cfg = getAIConfig();
    res.json({
      enabled: cfg.enabled,
      mode: !cfg.enabled ? 'disabled' : cfg.isRealAI ? 'real' : 'local',
      endpoint: cfg.isRealAI ? new URL(cfg.baseUrl).origin : null,
      model: cfg.model,
      configuration: cfg.isRealAI ? configurationId(cfg) : null,
    });
  } catch (error) { respondError(res, error); }
});

router.post('/suggest', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const body = requestBody(req);
    const prompt = `请对以下创新规划方案给出专业的改进建议：\n${projectText(body)}`;
    const { text: suggestion, ...metadata } = await callAI(prompt, '你是一位资深的企业创新管理顾问，请给出专业、具体、可操作的建议，使用中文回复。不要编造事实、评分或实施结果。', generateLocalSuggestion, body.allowExternal, body.configuration);
    res.json({ suggestion, ...metadata });
  } catch (error) { respondError(res, error); }
});

router.post('/improve', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const body = requestBody(req);
    const content = textField(body, 'content', PROJECT_LIMITS.content);
    const aspect = textField(body, 'aspect', 20);
    const map: Record<string, string> = { title: '优化标题', summary: '改进摘要', content: '完善内容', overall: '全面优化' };
    if (!Object.prototype.hasOwnProperty.call(map, aspect)) invalidInput();
    const prompt = `${map[aspect]}：\n${content}`;
    const { text: suggestion, ...metadata } = await callAI(prompt, '你是一位专业的文案优化顾问，使用中文回复。不要编造事实、评分或实施结果。', generateLocalSuggestion, body.allowExternal, body.configuration);
    res.json({ suggestion, ...metadata });
  } catch (error) { respondError(res, error); }
});

router.post('/ask', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const body = requestBody(req);
    const question = textField(body, 'question', 4000);
    const { text: answer, ...metadata } = await callAI(question, '你是一位资深的企业创新管理顾问，擅长激发创新思路。请针对用户的问题给出具体、可落地的创新方向建议，使用中文回复，条理清晰、分点作答。不要编造事实、评分或实施结果。', generateLocalAnswer, body.allowExternal, body.configuration);
    res.json({ answer, ...metadata });
  } catch (error) { respondError(res, error); }
});

router.post('/analyze/:id', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id;
    if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) invalidInput();
    const body = requestBody(req);
    const innovation = analysisProject(req, res);
    if (!innovation) return;
    const prompt = `请对以下创新规划进行分析：\n${projectText(innovation)}\n\n请从创新性、可行性、影响力三个维度给出改进建议，明确待验证的假设与缺失的信息。不要编造评分、数据或已实现的结果。`;
    const { text, ...metadata } = await callAI(prompt, '你是一位创新评估顾问。只基于提供的材料分析，区分事实与建议，不得虚构评分或实施成效。使用中文回复。', generateLocalSuggestion, body.allowExternal, body.configuration);

    // Reuse the live JWT/database check: account, token version and role may have changed.
    let sessionValid = false;
    let sessionError: unknown;
    authenticateToken(req, res, error => { sessionError = error; sessionValid = !error; });
    if (sessionError) throw sessionError;
    if (!sessionValid) return;
    const current = analysisProject(req, res);
    if (!current) return;
    if (current.revision !== innovation.revision || Object.keys(PROJECT_LIMITS).some(field => current[field] !== innovation[field])) {
      throw new AIError(409, 'AI_STALE_PROJECT', '项目内容已更新，请确认最新内容后重新发起分析');
    }
    const provenance = metadata.mode === 'local' ? '本地模板（演示，非模型分析）' : `AI 模型 ${metadata.model} 生成（非人工评审结论）`;
    const suggestion = `> 来源：${provenance}\n> 生成时间：${metadata.generatedAt}\n> 以下仅为参考建议，不代表已验证的评分或实施结果。\n\n${text}`;
    // No await between current-session/project checks and this synchronous durable write.
    run('UPDATE innovations SET ai_suggestion = ? WHERE id = ?', [suggestion, innovation.id]);
    res.json({ suggestion, ...metadata });
  } catch (error) { respondError(res, error); }
});

export default router;
