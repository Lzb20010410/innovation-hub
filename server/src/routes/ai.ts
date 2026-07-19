import { Router, Response } from 'express';
import { AuthRequest, authenticateToken } from '../middleware/auth';
import { queryOne, run } from '../models/database';
import { getAIConfig } from '../utils/aiSettings';

const router = Router();

const AI_DISABLED_NOTICE = 'ℹ️ AI 功能当前未启用，请联系管理员在「管理后台 → AI 设置」中开启。';

/**
 * 统一 AI 调用入口：实时读取数据库中的有效配置。
 * - 未启用：返回明确提示
 * - 启用但无有效密钥 / 请求失败：回退本地模板（fallbackFn）
 * - 启用且有有效密钥：调用 OpenAI 兼容接口
 */
async function callAI(
  prompt: string,
  systemPrompt: string,
  fallbackFn: (content: string) => string
): Promise<string> {
  const cfg = getAIConfig();
  if (!cfg.enabled) return AI_DISABLED_NOTICE;
  if (!cfg.hasValidKey) return fallbackFn(prompt);

  try {
    const response = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }], temperature: 0.7, max_tokens: 1500 }),
    });
    const data = await response.json() as any;
    return data.choices?.[0]?.message?.content || fallbackFn(prompt);
  } catch {
    return fallbackFn(prompt);
  }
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

/** 本地兜底：针对自由提问给出创新思路（按关键词匹配方向） */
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

router.post('/suggest', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const { title, summary, content, category } = req.body;
    const prompt = `请对以下创新规划方案给出专业的改进建议：\n标题：${title}\n摘要：${summary}\n分类：${category}\n内容：${content}`;
    const suggestion = await callAI(prompt, '你是一位资深的企业创新管理顾问，请给出专业、具体、可操作的建议，使用中文回复。', generateLocalSuggestion);
    res.json({ suggestion });
  } catch (err: any) { res.status(500).json({ error: '获取AI建议失败: ' + err.message }); }
});

router.post('/improve', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const { content, aspect } = req.body;
    const map: Record<string, string> = { title: '优化标题', summary: '改进摘要', content: '完善内容', overall: '全面优化' };
    const prompt = `${map[aspect] || map.overall}：\n${content}`;
    const suggestion = await callAI(prompt, '你是一位专业的文案优化顾问，使用中文回复。', generateLocalSuggestion);
    res.json({ suggestion });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/ask', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const { question } = req.body;
    if (!question || !String(question).trim()) { res.status(400).json({ error: '请输入问题' }); return; }
    const answer = await callAI(String(question).trim(), '你是一位资深的企业创新管理顾问，擅长激发创新思路。请针对用户的问题给出具体、可落地的创新方向建议，使用中文回复，条理清晰、分点作答。', generateLocalAnswer);
    res.json({ answer });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/analyze/:id', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    const prompt = `请对以下创新规划进行深度分析：\n标题：${innovation.title}\n摘要：${innovation.summary}\n分类：${innovation.category}\n内容：${innovation.content}\n\n请从创新性、可行性、影响力三个维度进行打分（1-10分）并给出分析报告。`;
    const suggestion = await callAI(prompt, '你是一位创新评估专家。请从创新性、可行性、影响力三个维度进行分析，使用中文回复。', generateLocalSuggestion);
    run('UPDATE innovations SET ai_suggestion = ? WHERE id = ?', [suggestion, innovation.id]);
    res.json({ suggestion });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

export default router;
