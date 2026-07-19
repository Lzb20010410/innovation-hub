import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { queryAll, queryOne, run } from '../models/database';
import { AuthRequest, authenticateToken, requireAdmin } from '../middleware/auth';
import { validatePassword } from '../utils/password';
import { getAIConfig, saveAIConfig, maskedKeyPreview } from '../utils/aiSettings';
import * as XLSX from 'xlsx';

const router = Router();

router.get('/users', authenticateToken, requireAdmin, (_req: AuthRequest, res: Response) => {
  try {
    const users = queryAll('SELECT id, username, display_name, email, department, role, created_at FROM users ORDER BY created_at DESC');
    res.json(users);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/users', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { username, password, display_name, email, department, role = 'user' } = req.body;
    if (!username || !password || !display_name) {
      res.status(400).json({ error: '用户名、密码和姓名为必填项' });
      return;
    }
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
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.put('/users/:id/role', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {  try {
    const { role } = req.body;
    if (!['user', 'admin', 'reviewer'].includes(role)) { res.status(400).json({ error: '无效的角色' }); return; }
    run('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);
    res.json({ message: '角色更新成功' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/innovations', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { status } = req.query;
    let sql = 'SELECT i.*, u.display_name as author_name, u.department as author_department FROM innovations i LEFT JOIN users u ON i.author_id = u.id';
    const params: any[] = [];
    if (status) { sql += ' WHERE i.status = ?'; params.push(status); }
    sql += ' ORDER BY i.created_at DESC';
    res.json(queryAll(sql, params));
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/export', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { status = 'approved' } = req.query as Record<string, string>;
    const innovations = queryAll(
      `SELECT i.id, i.title, i.summary, i.content, i.category, i.tags, u.display_name as author_name, u.department as author_department, i.status, i.likes_count, i.views_count, i.comments_count, i.created_at, i.updated_at FROM innovations i LEFT JOIN users u ON i.author_id = u.id WHERE i.status = ? ORDER BY i.created_at DESC`,
      [status]
    );
    const exportData = innovations.map((i: any) => ({
      '编号': i.id, '标题': i.title, '摘要': i.summary, '详细内容': i.content,
      '分类': i.category, '标签': i.tags, '提交人': i.author_name, '部门': i.author_department,
      '状态': i.status, '点赞数': i.likes_count, '浏览数': i.views_count, '评论数': i.comments_count,
      '创建时间': i.created_at, '更新时间': i.updated_at,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportData);
    ws['!cols'] = [{ wch: 6 },{ wch: 30 },{ wch: 50 },{ wch: 80 },{ wch: 12 },{ wch: 20 },{ wch: 12 },{ wch: 15 },{ wch: 10 },{ wch: 8 },{ wch: 8 },{ wch: 8 },{ wch: 20 },{ wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, '创新规划');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=innovations-${Date.now()}.xlsx`);
    res.send(buffer);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/import', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { data } = req.body;
    if (!data || !Array.isArray(data)) { res.status(400).json({ error: '无效的导入数据' }); return; }
    let count = 0;
    for (const item of data) {
      if (item['标题'] && item['摘要'] && item['详细内容']) {
        run("INSERT INTO innovations (title, summary, content, category, tags, author_id, status) VALUES (?, ?, ?, ?, ?, ?, 'approved')",
          [item['标题'], item['摘要'], item['详细内容'], item['分类'] || '其他', item['标签'] || null, req.user!.id]);
        count++;
      }
    }
    res.json({ message: `成功导入 ${count} 条创新规划`, count });
  } catch (err: any) { res.status(500).json({ error: '导入失败: ' + err.message }); }
});

router.get('/notifications', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const notifications = queryAll('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [req.user!.id]);
    const unreadRow = queryOne('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0', [req.user!.id]);
    res.json({ notifications, unread: unreadRow.count });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.put('/notifications/read', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user!.id]);
    res.json({ message: '已全部标为已读' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/categories', (_req: AuthRequest, res: Response) => {
  try {
    res.json(queryAll('SELECT * FROM categories ORDER BY sort_order'));
  } catch (err: any) { res.status(500).json({ error: err.message }); }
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
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// 保存 AI 配置；apiKey 留空=保持不变，clearKey=true=清除密钥回退本地模式
router.put('/ai-config', authenticateToken, requireAdmin, (req: AuthRequest, res: Response) => {
  try {
    const { enabled, apiKey, baseUrl, model, clearKey } = req.body;
    if (baseUrl !== undefined && baseUrl !== '' && !/^https?:\/\//.test(baseUrl)) {
      res.status(400).json({ error: '接口地址必须以 http:// 或 https:// 开头' });
      return;
    }
    if (model !== undefined && model !== '' && typeof model !== 'string') {
      res.status(400).json({ error: '模型名无效' });
      return;
    }
    const input: Parameters<typeof saveAIConfig>[0] = {};
    if (enabled !== undefined) input.enabled = !!enabled;
    if (baseUrl) input.baseUrl = baseUrl;
    if (model) input.model = model;
    if (clearKey === true) input.apiKey = '';
    else if (typeof apiKey === 'string' && apiKey.trim()) input.apiKey = apiKey;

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
  } catch (err: any) { res.status(500).json({ error: err.message }); }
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
      });
      if (!response.ok) {
        res.json({ ok: false, mode: 'real', message: `连接失败：HTTP ${response.status}，请检查密钥与接口地址` });
        return;
      }
      res.json({ ok: true, mode: 'real', message: `连接成功，模型 ${cfg.model} 可用` });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    res.json({ ok: false, message: `连接异常：${err.message}` });
  }
});

export default router;
