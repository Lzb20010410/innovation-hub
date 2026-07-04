import { Router, Response } from 'express';
import { queryAll, queryOne, run } from '../models/database';
import { AuthRequest, authenticateToken } from '../middleware/auth';

const router = Router();

router.get('/:innovationId', (req: AuthRequest, res: Response) => {
  try {
    const comments = queryAll(
      `SELECT c.*, u.display_name as user_name, u.avatar as user_avatar FROM comments c LEFT JOIN users u ON c.user_id = u.id WHERE c.innovation_id = ? ORDER BY c.created_at DESC`,
      [req.params.innovationId]
    );
    res.json(comments);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.post('/:innovationId', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const { content, parent_id } = req.body;
    if (!content) { res.status(400).json({ error: '评论内容不能为空' }); return; }
    const innovation = queryOne('SELECT * FROM innovations WHERE id = ?', [req.params.innovationId]);
    if (!innovation) { res.status(404).json({ error: '创新规划不存在' }); return; }

    const { lastId } = run('INSERT INTO comments (innovation_id, user_id, content, parent_id) VALUES (?, ?, ?, ?)',
      [req.params.innovationId, req.user!.id, content, parent_id || null]);
    run('UPDATE innovations SET comments_count = comments_count + 1 WHERE id = ?', [req.params.innovationId]);

    if (innovation.author_id !== req.user!.id) {
      run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)',
        [innovation.author_id, 'comment', '收到新评论', `${req.user!.username} 评论了您的创新规划「${innovation.title}」`, innovation.id]);
    }

    const comment = queryOne('SELECT c.*, u.display_name as user_name, u.avatar as user_avatar FROM comments c LEFT JOIN users u ON c.user_id = u.id WHERE c.id = ?', [lastId]);
    res.json(comment);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const comment = queryOne('SELECT * FROM comments WHERE id = ?', [req.params.id]);
    if (!comment) { res.status(404).json({ error: '评论不存在' }); return; }
    if (comment.user_id !== req.user!.id && req.user!.role !== 'admin') { res.status(403).json({ error: '无权删除' }); return; }
    run('DELETE FROM comments WHERE id = ?', [req.params.id]);
    run('UPDATE innovations SET comments_count = comments_count - 1 WHERE id = ?', [comment.innovation_id]);
    res.json({ message: '删除成功' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

export default router;
