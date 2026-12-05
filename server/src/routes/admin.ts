import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { queryAll, queryOne, run, transaction } from '../models/database';
import { profileInput, validUsername } from '../utils/userInput';
import { validateImport } from '../utils/importProjects';
import { AuthRequest, authenticateToken, requireAdmin } from '../middleware/auth';
import { validatePassword } from '../utils/password';
import { getAIConfig, saveAIConfig, maskedKeyPreview } from '../utils/aiSettings';
import * as XLSX from 'xlsx';

const router = Router();

router.get('/users', authenticateToken, requireAdmin, (_req: AuthRequest, res: Response) => {
  try {
    const users = queryAll('SELECT id, username, display_name, email, department, role, is_active, created_at FROM users ORDER BY created_at DESC');
    res.json(users);
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

router.post('/users', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { username, password, role = 'user' } = req.body || {};
    const profile = profileInput(req.body);
    if (!validUsername(username) || !profile) { res.status(400).json({ error: '用户名、姓名、邮箱或部门格式无效' }); return; }
    const { display_name, email, department } = profile;
    const pwdError = validatePassword(password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }
    if (!['user', 'admin', 'reviewer'].includes(role)) {
      res.status(400).json({ error: '无效的角色' });
      return;
    }
    const existing = queryOne('SELECT id FROM users WHERE username = ?', [username]);
    if (existing) {
      res.status(400).json({ error: '用户名已存在' });
      return;
    }
    const { lastId } = run(
      'INSERT INTO users (username, password, display_name, email, department, role) VALUES (?, ?, ?, ?, ?, ?)',
      [username, bcrypt.hashSync(password, 10), display_name, email || null, department || null, role]
    );
    res.json({ id: lastId, message: '用户创建成功' });
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

router.put('/users/:id/role', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { role } = req.body;
    if (!['user', 'admin', 'reviewer'].includes(role)) { res.status(400).json({ error: '无效的角色' }); return; }
    const user = queryOne('SELECT role, is_active FROM users WHERE id = ?', [req.params.id]);
    if (!user) { res.status(404).json({ error: '用户不存在' }); return; }
    if (role !== 'admin' && user.role === 'admin' && user.is_active === 1 &&
        queryOne("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1").count <= 1) {
      res.status(409).json({ error: '必须保留至少一名启用的管理员' }); return;
    }
    run('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);
    res.json({ message: '角色更新成功' });
  } catch { res.status(500).json({ error: '角色更新失败' }); }
});

router.put('/users/:id/status', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { is_active } = req.body;
    if (typeof is_active !== 'boolean') { res.status(400).json({ error: '账号状态无效' }); return; }
    const user = queryOne('SELECT role, is_active FROM users WHERE id = ?', [req.params.id]);
    if (!user) { res.status(404).json({ error: '用户不存在' }); return; }
    if (!is_active && user.role === 'admin' && user.is_active === 1 &&
        queryOne("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1").count <= 1) {
      res.status(409).json({ error: '必须保留至少一名启用的管理员' }); return;
    }
    run('UPDATE users SET is_active = ?, token_version = token_version + 1 WHERE id = ?', [is_active ? 1 : 0, req.params.id]);
    res.json({ message: is_active ? '账号已启用' : '账号已停用' });
  } catch { res.status(500).json({ error: '账号状态更新失败' }); }
});

router.put('/users/:id/password', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const error = validatePassword(req.body?.password);
    if (error) { res.status(400).json({ error }); return; }
    if (!queryOne('SELECT id FROM users WHERE id = ?', [req.params.id])) { res.status(404).json({ error: '用户不存在' }); return; }
    run('UPDATE users SET password = ?, token_version = token_version + 1 WHERE id = ?', [bcrypt.hashSync(req.body.password, 10), req.params.id]);
    res.json({ message: '密码已重置，旧会话已失效' });
  } catch { res.status(500).json({ error: '密码重置失败' }); }
});

router.get('/innovations', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { status } = req.query;
    let sql = 'SELECT i.*, u.display_name as author_name, u.department as author_department FROM innovations i LEFT JOIN users u ON i.author_id = u.id';
    const params: any[] = [];
    if (status) { sql += ' WHERE i.status = ?'; params.push(status); }
    sql += ' ORDER BY i.created_at DESC';
    res.json(queryAll(sql, params));
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

router.get('/export', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { status = 'approved' } = req.query as Record<string, string>;
    const innovations = queryAll(
      `SELECT i.*, u.display_name as author_name, u.department as author_department FROM innovations i LEFT JOIN users u ON i.author_id = u.id WHERE i.status = ? ORDER BY i.created_at DESC`,
      [status]
    );
    const exportData = innovations.map((i: any) => ({
      '编号': i.id, '标题': i.title, '摘要': i.summary, '详细内容': i.content,
      '分类': i.category, '标签': i.tags, '提交人': i.author_name, '部门': i.author_department,
      '状态': i.status, '点赞数': i.likes_count, '浏览数': i.views_count, '评论数': i.comments_count,
      '创建时间': i.created_at, '更新时间': i.updated_at,
      '来源': i.source_type, '比赛年份': i.competition_year, '比赛名称': i.competition_name, '奖项': i.award,
      '团队成员': i.team_members, '项目部门': i.project_department, '实施状态': i.implementation_status, '实际成效': i.outcomes,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportData.map(item => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, value == null ? '' : String(value)]))));
    ws['!cols'] = [{ wch: 6 },{ wch: 30 },{ wch: 50 },{ wch: 80 },{ wch: 12 },{ wch: 20 },{ wch: 12 },{ wch: 15 },{ wch: 10 },{ wch: 8 },{ wch: 8 },{ wch: 8 },{ wch: 20 },{ wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, '创新规划');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=innovations-${Date.now()}.xlsx`);
    res.send(buffer);
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

router.post('/import', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { data, preview, confirm } = req.body || {};
    if (!Array.isArray(data) || data.length < 1 || data.length > 200 || (preview !== true && confirm !== true) || preview === true && confirm === true) {
      res.status(400).json({ error: '请提供 1–200 行数据，并选择预览或明确确认导入' }); return;
    }
    const result = validateImport(data);
    if (preview === true) { res.json(result); return; }
    if (!result.valid) { res.status(400).json({ error: '导入未执行，请修正所有错误后重试', ...result }); return; }
    transaction(() => {
      const reviewers = queryAll("SELECT id FROM users WHERE role IN ('admin', 'reviewer') AND is_active = 1");
      for (const item of result.rows) {
        const fields = Object.keys(item).filter(key => key !== 'row');
        const created = run(`INSERT INTO innovations (${fields.join(', ')}, author_id, status) VALUES (${fields.map(() => '?').join(', ')}, ?, 'pending')`, [...fields.map(key => item[key]), req.user!.id]);
        run("INSERT INTO project_events (innovation_id, actor_id, action, to_status) VALUES (?, ?, 'imported', 'pending')", [created.lastId, req.user!.id]);
        for (const reviewer of reviewers) run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)', [reviewer.id, 'new_submission', '导入成果等待审核', `「${item.title}」已导入，请核对原始档案后审核`, created.lastId]);
      }
    });
    res.json({ message: `已导入 ${result.rows.length} 条成果，等待其他评审审核`, count: result.rows.length });
  } catch { res.status(500).json({ error: '导入失败，未保存本批数据，请稍后重试' }); }
});

router.get('/notifications', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const notifications = queryAll('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [req.user!.id]);
    const unreadRow = queryOne('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0', [req.user!.id]);
    res.json({ notifications, unread: unreadRow.count });
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

router.put('/notifications/read', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user!.id]);
    res.json({ message: '已全部标为已读' });
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

router.get('/categories', (_req: AuthRequest, res: Response) => {
  try {
    res.json(queryAll('SELECT * FROM categories ORDER BY sort_order'));
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

/* ========== AI 配置（仅管理员） ========== */

// 读取当前 AI 配置（密钥脱敏返回，完整密钥永不回传浏览器）
router.get('/ai-config', authenticateToken, requireAdmin, (_req: AuthRequest, res: Response) => {
  try {
    const cfg = getAIConfig();
    res.json({
      enabled: cfg.enabled,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      hasValidKey: cfg.hasValidKey,
      isRealAI: cfg.isRealAI,
      keyPreview: maskedKeyPreview(cfg.apiKey),
      mode: !cfg.enabled ? 'disabled' : cfg.isRealAI ? 'real' : 'local',
    });
  } catch (err: any) { res.status(500).json({ error: '管理操作失败，请稍后重试' }); }
});

// 保存 AI 配置；apiKey 留空=保持不变，clearKey=true=清除密钥回退本地模式
router.put('/ai-config', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { enabled, apiKey, baseUrl, model, clearKey } = req.body || {};
    if (enabled !== undefined && typeof enabled !== 'boolean' || clearKey !== undefined && typeof clearKey !== 'boolean' ||
        [apiKey, baseUrl, model].some(value => value !== undefined && typeof value !== 'string')) {
      res.status(400).json({ error: 'AI 配置字段格式无效' }); return;
    }
    const input: Parameters<typeof saveAIConfig>[0] = {};
    if (enabled !== undefined) input.enabled = enabled;
    if (baseUrl !== undefined) input.baseUrl = baseUrl;
    if (model !== undefined) input.model = model;
    if (clearKey === true) input.apiKey = '';
    else if (apiKey?.trim()) input.apiKey = apiKey;

    saveAIConfig(input);
    const cfg = getAIConfig();
    res.json({
      message: 'AI 配置已保存',
      enabled: cfg.enabled,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      hasValidKey: cfg.hasValidKey,
      isRealAI: cfg.isRealAI,
      keyPreview: maskedKeyPreview(cfg.apiKey),
      mode: !cfg.enabled ? 'disabled' : cfg.isRealAI ? 'real' : 'local',
    });
  } catch (err) { res.status(err instanceof TypeError ? 400 : 500).json({ error: err instanceof TypeError ? 'AI 配置无效，请检查地址、模型与字段格式' : '配置保存失败' }); }
});

// 用当前配置测试连通性
router.post('/ai-config/test', authenticateToken, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const cfg = getAIConfig();
    if (!cfg.enabled) { res.json({ ok: false, mode: 'disabled', message: 'AI 功能未启用' }); return; }
    if (!cfg.hasValidKey) { res.json({ ok: false, mode: 'local', message: '未配置有效 API Key，当前为本地兜底模式' }); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 5 }),
        signal: controller.signal,
        redirect: 'error',
      });
      if (!response.ok) {
        res.json({ ok: false, mode: 'real', message: `连接失败：HTTP ${response.status}，请检查密钥与接口地址` });
        return;
      }
      if (!response.body) throw new Error('Missing body');
      const reader = response.body.getReader();
      const chunks: Buffer[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 256 * 1024) throw new Error('Response too large');
        chunks.push(Buffer.from(value));
      }
      const content = JSON.parse(Buffer.concat(chunks).toString('utf8'))?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) throw new Error('Invalid response');
      res.json({ ok: true, mode: 'real', message: '本次连接测试已收到有效响应；不代表后续请求一定成功' });
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  } catch (err: any) {
    res.json({ ok: false, message: '连接失败、超时或响应无效，请检查服务器网络与配置后重试' });
  }
});

export default router;
