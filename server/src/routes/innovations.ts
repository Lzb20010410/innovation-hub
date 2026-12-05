import { Router, Response } from 'express';
import { queryAll, queryOne, run, transaction } from '../models/database';
import { AuthRequest, authenticateToken, requireReviewer, optionalAuthentication } from '../middleware/auth';
import { deleteFileByStoredName, ownedUploads } from './uploads';
import { canReadProject, readableProject } from '../utils/projectAccess';

const router = Router();
const projectFields = ['title', 'summary', 'content', 'category', 'tags', 'cover_image', 'source_type', 'competition_year', 'competition_name', 'award', 'team_members', 'project_department', 'implementation_status', 'outcomes'];

function projectInput(body: any, previous?: any, allowApproved = false): Record<string, any> | null {
  const value: Record<string, any> = {};
  for (const field of projectFields) value[field] = body[field] !== undefined ? body[field] : previous?.[field] ?? null;
  value.status = body.status ?? (previous?.status === 'draft' ? 'draft' : 'pending');
  if (!['draft', 'pending', ...(allowApproved ? ['approved'] : [])].includes(value.status)) return null;
  for (const [field, limit] of Object.entries({ title: 200, summary: 1000, content: 50000, category: 100, tags: 500, cover_image: 2000, competition_name: 100, award: 100, team_members: 500, project_department: 100, outcomes: 5000 })) {
    if (value[field] != null && (typeof value[field] !== 'string' || value[field].length > limit)) return null;
    if (typeof value[field] === 'string') value[field] = value[field].trim();
  }
  if (!value.title) return null;
  if (value.status !== 'draft' && (!value.summary || !value.content || !value.category)) return null;
  value.summary ??= '';
  value.content ??= '';
  value.category ||= '其他';
  if (value.source_type != null && !['daily', 'competition'].includes(value.source_type)) return null;
  if (value.implementation_status != null && !['idea', 'pilot', 'implemented'].includes(value.implementation_status)) return null;
  if (value.competition_year != null && (!Number.isInteger(value.competition_year) || value.competition_year < 1900 || value.competition_year > new Date().getFullYear() + 1)) return null;
  if (value.source_type === 'competition' && value.status !== 'draft' && !value.competition_year) return null;
  if (value.source_type === 'daily') { value.competition_year = null; value.competition_name = null; value.award = null; }
  return value;
}

function recordEvent(id: number, actor: number, action: string, from: string | null, to: string, reason: string | null = null) {
  run('INSERT INTO project_events (innovation_id, actor_id, action, from_status, to_status, reason) VALUES (?, ?, ?, ?, ?, ?)', [id, actor, action, from, to, reason]);
}

function notifyReviewers(id: number, title: string) {
  for (const reviewer of queryAll("SELECT id FROM users WHERE role IN ('admin', 'reviewer') AND is_active = 1")) {
    run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)', [reviewer.id, 'new_submission', '投稿等待审核', `「${title}」已提交，请查看最新版本后审核`, id]);
  }
}

function validRevision(revision: unknown, project: any, res: Response): boolean {
  if (!Number.isSafeInteger(revision) || Number(revision) < 1) { res.status(400).json({ error: '请提供当前版本号' }); return false; }
  if (revision !== project.revision) { res.status(409).json({ error: '项目已被修改，请刷新后核对最新版本' }); return false; }
  return true;
}

function removePhysicalFiles(files: any[]): boolean {
  let pending = false;
  for (const file of files) {
    try { deleteFileByStoredName(file.stored_name); }
    catch { pending = true; console.error('附件记录已移除，磁盘清理失败，请检查数据目录权限'); }
  }
  return pending;
}

router.get('/', optionalAuthentication, (req: AuthRequest, res: Response) => {
  try {
    const { page = '1', limit = '12', category, search, sort = 'latest', status = 'approved' } = req.query;
    if (![page, limit, sort, status].every(value => typeof value === 'string') ||
        !/^[1-9]\d*$/.test(String(page)) || !/^[1-9]\d*$/.test(String(limit)) ||
        !Number.isSafeInteger(Number(page)) || Number(page) > 1000000 || Number(limit) > 100 ||
        !['draft', 'pending', 'approved', 'rejected'].includes(String(status)) ||
        !['latest', 'hot', 'views', 'comments'].includes(String(sort)) ||
        category !== undefined && (typeof category !== 'string' || category.length > 100) ||
        search !== undefined && (typeof search !== 'string' || search.length > 200)) {
      res.status(400).json({ error: '筛选或分页参数无效' }); return;
    }
    const pageNum = Number(page);
    const limitNum = Number(limit);
    const offset = (pageNum - 1) * limitNum;
    if (status !== 'approved' && !req.user) { res.status(401).json({ error: '请先登录' }); return; }
    let where = 'WHERE i.status = ?';
    const params: any[] = [status];
    if (status !== 'approved' && req.user?.role !== 'admin' && !(req.user?.role === 'reviewer' && status !== 'draft')) {
      where += ' AND i.author_id = ?'; params.push(req.user!.id);
    }
    if (category) { where += ' AND i.category = ?'; params.push(category); }
    if (search) {
      where += ' AND (i.title LIKE ? OR i.summary LIKE ? OR i.tags LIKE ?)';
      const s = `%${search}%`; params.push(s, s, s);
    }

    for (const field of ['source_type', 'competition_year', 'implementation_status']) {
      const value = req.query[field];
      if (value === undefined) continue;
      const valid = typeof value === 'string' && (field === 'source_type' ? ['daily', 'competition'].includes(value)
        : field === 'implementation_status' ? ['idea', 'pilot', 'implemented'].includes(value)
        : /^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= new Date().getFullYear() + 1);
      if (!valid) { res.status(400).json({ error: '档案筛选参数无效' }); return; }
      where += ` AND i.${field} = ?`; params.push(value);
    }

    let order = 'ORDER BY i.created_at DESC';
    if (sort === 'hot') order = 'ORDER BY i.likes_count DESC, i.views_count DESC';
    if (sort === 'views') order = 'ORDER BY i.views_count DESC';
    if (sort === 'comments') order = 'ORDER BY i.comments_count DESC';

    const total = queryOne(`SELECT COUNT(*) as count FROM innovations i ${where}`, params);
    const data = queryAll(`SELECT i.*, u.display_name as author_name, u.avatar as author_avatar, u.department as author_department FROM innovations i LEFT JOIN users u ON i.author_id = u.id ${where} ${order} LIMIT ? OFFSET ?`, [...params, limitNum, offset]);

    res.json({ data, total: total.count, page: pageNum, limit: limitNum, totalPages: Math.ceil(total.count / limitNum) });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/hot', (_req: AuthRequest, res: Response) => {
  try {
    const data = queryAll(`SELECT i.*, u.display_name as author_name, u.avatar as author_avatar FROM innovations i LEFT JOIN users u ON i.author_id = u.id WHERE i.status = 'approved' ORDER BY i.likes_count DESC, i.views_count DESC LIMIT 10`);
    res.json(data);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/stats', (_req: AuthRequest, res: Response) => {
  try {
    const totalInnovations = queryOne("SELECT COUNT(*) as count FROM innovations WHERE status = 'approved'").count;
    const totalUsers = queryOne('SELECT COUNT(*) as count FROM users').count;
    const totalLikes = queryOne("SELECT COALESCE(SUM(likes_count),0) as count FROM innovations WHERE status = 'approved'").count;
    const totalComments = queryOne("SELECT COUNT(*) as count FROM comments c JOIN innovations i ON c.innovation_id = i.id WHERE i.status = 'approved'").count;
    const categoryStats = queryAll("SELECT category, COUNT(*) as count FROM innovations WHERE status = 'approved' GROUP BY category ORDER BY count DESC");
    const monthlyStats = queryAll("SELECT strftime('%Y-%m', created_at) as month, COUNT(*) as count FROM innovations WHERE status = 'approved' GROUP BY month ORDER BY month DESC LIMIT 12");
    res.json({ totalInnovations, totalUsers, totalLikes, totalComments, categoryStats, monthlyStats });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/my', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const { status } = req.query;
    let where = 'WHERE i.author_id = ?';
    const params: any[] = [req.user!.id];
    if (status && status !== 'all') { where += ' AND i.status = ?'; params.push(status); }
    const data = queryAll(`SELECT i.*, u.display_name as author_name FROM innovations i LEFT JOIN users u ON i.author_id = u.id ${where} ORDER BY i.created_at DESC`, params);
    res.json(data);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/pending', authenticateToken, requireReviewer, (_req: AuthRequest, res: Response) => {
  try {
    const data = queryAll(`SELECT i.*, u.display_name as author_name, u.department as author_department FROM innovations i LEFT JOIN users u ON i.author_id = u.id WHERE i.status = 'pending' ORDER BY i.created_at ASC`);
    res.json(data);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/favorites', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const projects = queryAll('SELECT i.*, u.display_name AS author_name FROM favorites f JOIN innovations i ON i.id = f.innovation_id LEFT JOIN users u ON u.id = i.author_id WHERE f.user_id = ? ORDER BY f.created_at DESC, f.id DESC', [req.user!.id]);
    res.json(projects.filter(project => canReadProject(project, req.user)));
  } catch { res.status(500).json({ error: '收藏列表加载失败' }); }
});

router.get('/:id', optionalAuthentication, (req: AuthRequest, res: Response) => {
  try {
    const project = readableProject(req.params.id, req, res);
    if (!project) return;
    const innovation = queryOne(`SELECT i.*, u.display_name as author_name, u.avatar as author_avatar, u.department as author_department FROM innovations i LEFT JOIN users u ON i.author_id = u.id WHERE i.id = ?`, [project.id]);
    run('UPDATE innovations SET views_count = views_count + 1 WHERE id = ?', [req.params.id]);
    innovation.views_count += 1;
    innovation.attachments = queryAll('SELECT id, stored_name, original_name, mime_type, size FROM attachments WHERE innovation_id = ? ORDER BY id', [req.params.id]);
    innovation.history = req.user && (req.user.id === project.author_id || ['admin', 'reviewer'].includes(req.user.role))
      ? queryAll('SELECT e.*, u.display_name AS actor_name FROM project_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.innovation_id = ? ORDER BY e.id', [project.id]) : [];
    res.json(innovation);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const input = projectInput(req.body, undefined, req.user!.role === 'admin');
    if (!input) { res.status(400).json({ error: '投稿字段无效；草稿需标题，提交与直接入库需完整正文与档案信息' }); return; }
    const uploaded = ownedUploads(req.body.attachments, req.user!.id);
    if (!uploaded) { res.status(400).json({ error: '附件无效、已被使用或不属于当前用户' }); return; }
    const lastId = transaction(() => {
      const fields = [...projectFields, 'author_id', 'status'];
      const created = run(`INSERT INTO innovations (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`,
        [...projectFields.map(field => input[field]), req.user!.id, input.status]);
      for (const att of uploaded) {
        run('INSERT INTO attachments (innovation_id, stored_name, original_name, mime_type, size) VALUES (?, ?, ?, ?, ?)',
          [created.lastId, att.stored_name, att.original_name, att.mime_type, att.size]);
      }
      recordEvent(created.lastId, req.user!.id, input.status === 'draft' ? 'created' : input.status === 'approved' ? 'admin_publish' : 'submitted', null, input.status);
      if (input.status === 'pending') notifyReviewers(created.lastId, input.title);
      return created.lastId;
    });
    res.json({ id: lastId, status: input.status, revision: 1, message: input.status === 'draft' ? '已保存为草稿' : input.status === 'approved' ? '已直接入库' : '投稿成功，等待审核' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    if (innovation.author_id !== req.user!.id && req.user!.role !== 'admin') { res.status(403).json({ error: '无权修改' }); return; }
    if (!validRevision(req.body.revision, innovation, res)) return;
    const input = projectInput(req.body, innovation);
    if (!input) { res.status(400).json({ error: '投稿字段无效；提交需完整正文与档案信息' }); return; }
    const previous = queryAll('SELECT * FROM attachments WHERE innovation_id = ?', [innovation.id]);
    const selection = req.body.attachments === undefined ? previous : req.body.attachments;
    if (!Array.isArray(selection) || selection.length > 5 || new Set(selection.map(att => att?.stored_name)).size !== selection.length) {
      res.status(400).json({ error: '附件列表无效' }); return;
    }
    const kept: any[] = [], added: any[] = [];
    for (const att of selection) {
      const existing = previous.find(item => item.stored_name === att?.stored_name);
      if (existing) {
        if (att.id !== undefined && att.id !== existing.id) { res.status(400).json({ error: '附件标识不匹配' }); return; }
        kept.push(existing);
      } else {
        const uploaded = ownedUploads([att], req.user!.id);
        if (!uploaded) { res.status(400).json({ error: '附件无效或不属于当前用户' }); return; }
        added.push(uploaded[0]);
      }
    }
    const removed = previous.filter(att => !kept.some(item => item.id === att.id));
    transaction(() => {
      run(`UPDATE innovations SET ${projectFields.map(field => `${field} = ?`).join(', ')}, status = ?, revision = revision + 1, reviewer_id = NULL, reviewed_at = NULL, reject_reason = NULL, ai_suggestion = NULL, updated_at = datetime('now','localtime') WHERE id = ?`,
        [...projectFields.map(field => input[field]), input.status, innovation.id]);
      for (const att of removed) {
        run('DELETE FROM attachments WHERE id = ?', [att.id]);
        if (!queryOne('SELECT id FROM attachments WHERE stored_name = ?', [att.stored_name])) run('DELETE FROM uploaded_files WHERE stored_name = ?', [att.stored_name]);
      }
      for (const att of added) run('INSERT INTO attachments (innovation_id, stored_name, original_name, mime_type, size) VALUES (?, ?, ?, ?, ?)', [innovation.id, att.stored_name, att.original_name, att.mime_type, att.size]);
      recordEvent(innovation.id, req.user!.id, input.status === 'pending' ? 'submitted' : 'saved', innovation.status, input.status);
      if (input.status === 'pending') notifyReviewers(innovation.id, input.title);
    });
    const cleanupPending = removePhysicalFiles(removed);
    res.json({ id: innovation.id, status: input.status, revision: innovation.revision + 1, cleanupPending, message: input.status === 'draft' ? '草稿已保存' : '已提交最新版本，等待审核' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/review', authenticateToken, requireReviewer, (req: AuthRequest, res: Response) => {
  try {
    const { action, reject_reason } = req.body;
    if (!['approve', 'reject'].includes(action) || action === 'reject' && (typeof reject_reason !== 'string' || !reject_reason.trim() || reject_reason.length > 2000)) {
      res.status(400).json({ error: '审核操作无效，驳回时须填写原因（最多 2000 字）' }); return;
    }
    const innovation = readableProject(req.params.id, req, res);
    if (!innovation) return;
    if (!validRevision(req.body.revision, innovation, res)) return;
    if (innovation.status !== 'pending') { res.status(409).json({ error: '仅待审核项目可以审核' }); return; }
    if (innovation.author_id === req.user!.id) { res.status(403).json({ error: '不能审核自己提交的项目，请由其他评审处理' }); return; }
    const status = action === 'approve' ? 'approved' : 'rejected';
    const reason = action === 'reject' ? reject_reason.trim() : null;
    transaction(() => {
      run("UPDATE innovations SET status = ?, reviewer_id = ?, reviewed_at = datetime('now','localtime'), reject_reason = ?, revision = revision + 1, updated_at = datetime('now','localtime') WHERE id = ?", [status, req.user!.id, reason, innovation.id]);
      recordEvent(innovation.id, req.user!.id, action, innovation.status, status, reason);
      run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)',
        [innovation.author_id, status, action === 'approve' ? '投稿已通过' : '投稿需修改', `「${innovation.title}」${reason ? `需修改：${reason}` : '已通过审核'}`, innovation.id]);
    });
    res.json({ status, revision: innovation.revision + 1, message: action === 'approve' ? '已通过' : '已驳回' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/like', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    if (!readableProject(req.params.id, req, res)) return;
    const existing = queryOne('SELECT id FROM likes WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    transaction(() => {
      if (existing) {
        run('DELETE FROM likes WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
        run('UPDATE innovations SET likes_count = MAX(0, likes_count - 1) WHERE id = ?', [req.params.id]);
      } else {
        run('INSERT INTO likes (innovation_id, user_id) VALUES (?, ?)', [req.params.id, req.user!.id]);
        run('UPDATE innovations SET likes_count = likes_count + 1 WHERE id = ?', [req.params.id]);
      }
    });
    res.json({ liked: !existing });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/like-status', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    if (!readableProject(req.params.id, req, res)) return;
    const existing = queryOne('SELECT id FROM likes WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    res.json({ liked: !!existing });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/favorite-status', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    if (!readableProject(req.params.id, req, res)) return;
    res.json({ favorited: !!queryOne('SELECT id FROM favorites WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]) });
  } catch { res.status(500).json({ error: '收藏状态加载失败' }); }
});

router.post('/:id/favorite', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    if (!readableProject(req.params.id, req, res)) return;
    const existing = queryOne('SELECT id FROM favorites WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    if (existing) {
      run('DELETE FROM favorites WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
      res.json({ favorited: false });
    } else {
      run('INSERT INTO favorites (innovation_id, user_id) VALUES (?, ?)', [req.params.id, req.user!.id]);
      res.json({ favorited: true });
    }
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id/attachments/:attId', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    if (innovation.author_id !== req.user!.id && req.user!.role !== 'admin') { res.status(403).json({ error: '无权操作' }); return; }
    const att = queryOne('SELECT * FROM attachments WHERE id = ? AND innovation_id = ?', [req.params.attId, req.params.id]);
    if (!att) { res.status(404).json({ error: '附件不存在' }); return; }
    if (!validRevision(req.body?.revision, innovation, res)) return;
    const status = innovation.status === 'approved' ? 'pending' : innovation.status;
    transaction(() => {
      run('DELETE FROM attachments WHERE id = ?', [att.id]);
      if (!queryOne('SELECT id FROM attachments WHERE stored_name = ?', [att.stored_name])) run('DELETE FROM uploaded_files WHERE stored_name = ?', [att.stored_name]);
      run("UPDATE innovations SET status = ?, revision = revision + 1, ai_suggestion = NULL, reviewer_id = NULL, reviewed_at = NULL, updated_at = datetime('now','localtime') WHERE id = ?", [status, innovation.id]);
      recordEvent(innovation.id, req.user!.id, 'attachment_removed', innovation.status, status);
      if (status === 'pending') notifyReviewers(innovation.id, innovation.title);
    });
    const cleanupPending = removePhysicalFiles([att]);
    res.json({ status, revision: innovation.revision + 1, cleanupPending, message: status === 'pending' ? '附件已删除，最新版本等待审核' : '附件已删除' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    if (innovation.author_id !== req.user!.id && req.user!.role !== 'admin') { res.status(403).json({ error: '无权删除' }); return; }
    if (req.user!.role !== 'admin' && !['draft', 'rejected'].includes(innovation.status)) { res.status(409).json({ error: '请先保存为草稿撤回投稿，再删除' }); return; }
    const atts = queryAll('SELECT stored_name FROM attachments WHERE innovation_id = ?', [innovation.id]);
    transaction(() => {
      for (const table of ['comments', 'likes', 'favorites', 'project_events', 'attachments']) run(`DELETE FROM ${table} WHERE innovation_id = ?`, [innovation.id]);
      run('DELETE FROM notifications WHERE related_id = ?', [innovation.id]);
      for (const att of atts) if (!queryOne('SELECT id FROM attachments WHERE stored_name = ?', [att.stored_name])) run('DELETE FROM uploaded_files WHERE stored_name = ?', [att.stored_name]);
      run('DELETE FROM innovations WHERE id = ?', [innovation.id]);
    });
    const cleanupPending = removePhysicalFiles(atts);
    res.json({ cleanupPending, message: '删除成功' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

export default router;
