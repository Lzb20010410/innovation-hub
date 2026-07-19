import { Router, Response } from 'express';
import { queryAll, queryOne, run } from '../models/database';
import { AuthRequest, authenticateToken, requireReviewer } from '../middleware/auth';
import { deleteFileByStoredName } from './uploads';

const router = Router();

router.get('/', (req: AuthRequest, res: Response) => {
  try {
    const { page = '1', limit = '12', category, search, sort = 'latest', status = 'approved' } = req.query as Record<string, string>;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const offset = (pageNum - 1) * limitNum;

    let where = 'WHERE i.status = ?';
    const params: any[] = [status];
    if (category) { where += ' AND i.category = ?'; params.push(category); }
    if (search) {
      where += ' AND (i.title LIKE ? OR i.summary LIKE ? OR i.tags LIKE ?)';
      const s = `%${search}%`; params.push(s, s, s);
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
    const totalLikes = queryOne('SELECT COALESCE(SUM(likes_count),0) as count FROM innovations').count;
    const totalComments = queryOne('SELECT COUNT(*) as count FROM comments').count;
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

router.get('/:id', (req: AuthRequest, res: Response) => {
  try {
    const innovation = queryOne(`SELECT i.*, u.display_name as author_name, u.avatar as author_avatar, u.department as author_department, u.email as author_email FROM innovations i LEFT JOIN users u ON i.author_id = u.id WHERE i.id = ?`, [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    run('UPDATE innovations SET views_count = views_count + 1 WHERE id = ?', [req.params.id]);
    innovation.views_count += 1;
    innovation.attachments = queryAll('SELECT id, stored_name, original_name, mime_type, size FROM attachments WHERE innovation_id = ? ORDER BY id', [req.params.id]);
    res.json(innovation);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const { title, summary, content, category, tags, cover_image, status = 'pending', attachments } = req.body;
    if (!title || !summary || !content || !category) { res.status(400).json({ error: '标题、摘要、内容和分类为必填项' }); return; }
    const finalStatus = status === 'draft' ? 'draft' : 'pending';
    const { lastId } = run('INSERT INTO innovations (title, summary, content, category, tags, cover_image, author_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [title, summary, content, category, tags || null, cover_image || null, req.user!.id, finalStatus]);
    // 关联附件（最多 5 个，元数据来自上传接口返回）
    if (Array.isArray(attachments)) {
      for (const att of attachments.slice(0, 5)) {
        if (att && att.stored_name && att.original_name) {
          run('INSERT INTO attachments (innovation_id, stored_name, original_name, mime_type, size) VALUES (?, ?, ?, ?, ?)',
            [lastId, att.stored_name, att.original_name, att.mime_type || null, att.size || 0]);
        }
      }
    }
    if (finalStatus === 'pending') {
      const admins = queryAll("SELECT id FROM users WHERE role IN ('admin', 'reviewer')");
      for (const admin of admins) {
        run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)',
          [admin.id, 'new_submission', '新的创新规划投稿', `${req.user!.username} 提交了新的创新规划「${title}」`, lastId]);
      }
    }
    res.json({ id: lastId, message: finalStatus === 'draft' ? '已保存为草稿' : '投稿成功，等待审核' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    if (innovation.author_id !== req.user!.id && req.user!.role !== 'admin') { res.status(403).json({ error: '无权修改' }); return; }
    const { title, summary, content, category, tags, cover_image } = req.body;
    run(`UPDATE innovations SET title = COALESCE(?, title), summary = COALESCE(?, summary), content = COALESCE(?, content), category = COALESCE(?, category), tags = COALESCE(?, tags), cover_image = COALESCE(?, cover_image), updated_at = datetime('now','localtime') WHERE id = ?`,
      [title, summary, content, category, tags, cover_image, req.params.id]);
    res.json({ message: '更新成功' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/review', authenticateToken, requireReviewer, (req: AuthRequest, res: Response) => {
  try {
    const { action, reject_reason } = req.body;
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    if (action === 'approve') {
      run("UPDATE innovations SET status = 'approved', reviewer_id = ?, reviewed_at = datetime('now','localtime') WHERE id = ?", [req.user!.id, req.params.id]);
      run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)',
        [innovation.author_id, 'approved', '投稿已通过', `您的创新规划「${innovation.title}」已通过审核`, innovation.id]);
    } else if (action === 'reject') {
      run("UPDATE innovations SET status = 'rejected', reviewer_id = ?, reviewed_at = datetime('now','localtime'), reject_reason = ? WHERE id = ?",
        [req.user!.id, reject_reason || '未通过审核', req.params.id]);
      run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)',
        [innovation.author_id, 'rejected', '投稿未通过', `您的创新规划「${innovation.title}」未通过审核：${reject_reason || '未通过'}`, innovation.id]);
    }
    res.json({ message: action === 'approve' ? '已通过' : '已驳回' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/like', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const existing = queryOne('SELECT id FROM likes WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    if (existing) {
      run('DELETE FROM likes WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
      run('UPDATE innovations SET likes_count = likes_count - 1 WHERE id = ?', [req.params.id]);
      res.json({ liked: false });
    } else {
      run('INSERT INTO likes (innovation_id, user_id) VALUES (?, ?)', [req.params.id, req.user!.id]);
      run('UPDATE innovations SET likes_count = likes_count + 1 WHERE id = ?', [req.params.id]);
      res.json({ liked: true });
    }
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/like-status', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const existing = queryOne('SELECT id FROM likes WHERE innovation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    res.json({ liked: !!existing });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/favorite', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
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
    run('DELETE FROM attachments WHERE id = ?', [att.id]);
    deleteFileByStoredName(att.stored_name);
    res.json({ message: '附件已删除' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.id]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }
    if (innovation.author_id !== req.user!.id && req.user!.role !== 'admin') { res.status(403).json({ error: '无权删除' }); return; }
    // 级联清理附件：先删记录再删磁盘文件
    const atts = queryAll('SELECT stored_name FROM attachments WHERE innovation_id = ?', [req.params.id]);
    run('DELETE FROM attachments WHERE innovation_id = ?', [req.params.id]);
    for (const a of atts) deleteFileByStoredName(a.stored_name);
    run('DELETE FROM innovations WHERE id = ?', [req.params.id]);
    res.json({ message: '删除成功' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

export default router;
