import { Router, Response } from 'express';
import { queryAll, queryOne, run, transaction } from '../models/database';
import { AuthRequest, authenticateToken, optionalAuthentication } from '../middleware/auth';
import { readableProject } from '../utils/projectAccess';

const router = Router();

router.get('/:innovationId', optionalAuthentication, (req: AuthRequest, res: Response) => {
  try {
    if (!readableProject(req.params.innovationId, req, res)) return;
    res.json(queryAll(
      'SELECT c.*, u.display_name as user_name, u.avatar as user_avatar FROM comments c LEFT JOIN users u ON c.user_id = u.id WHERE c.innovation_id = ? ORDER BY c.created_at DESC, c.id DESC',
      [req.params.innovationId]
    ));
  } catch { res.status(500).json({ error: '讨论加载失败' }); }
});

router.post('/:innovationId', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const innovation = readableProject(req.params.innovationId, req, res);
    if (!innovation) return;
    const { content, parent_id } = req.body;
    if (typeof content !== 'string' || !content.trim() || content.length > 5000) { res.status(400).json({ error: '讨论内容应为 1 至 5000 字' }); return; }
    if (parent_id != null && (!Number.isSafeInteger(parent_id) || !queryOne('SELECT id FROM comments WHERE id = ? AND innovation_id = ?', [parent_id, innovation.id]))) {
      res.status(400).json({ error: '被回复的讨论不存在于当前项目' }); return;
    }
    const lastId = transaction(() => {
      const created = run('INSERT INTO comments (innovation_id, user_id, content, parent_id) VALUES (?, ?, ?, ?)',
        [innovation.id, req.user!.id, content.trim(), parent_id || null]);
      run('UPDATE innovations SET comments_count = comments_count + 1 WHERE id = ?', [innovation.id]);
      if (innovation.author_id !== req.user!.id) {
        run('INSERT INTO notifications (user_id, type, title, content, related_id) VALUES (?, ?, ?, ?, ?)',
          [innovation.author_id, 'comment', '收到新评论', `${req.user!.username} 评论了您的创新规划「${innovation.title}」`, innovation.id]);
      }
      return created.lastId;
    });
    res.json(queryOne('SELECT c.*, u.display_name as user_name, u.avatar as user_avatar FROM comments c LEFT JOIN users u ON c.user_id = u.id WHERE c.id = ?', [lastId]));
  } catch { res.status(500).json({ error: '讨论发布失败' }); }
});

router.delete('/:id', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const comment = queryOne('SELECT * FROM comments WHERE id = ?', [req.params.id]);
    if (!comment) { res.status(404).json({ error: '评论不存在' }); return; }
    if (!readableProject(String(comment.innovation_id), req, res)) return;
    if (comment.user_id !== req.user!.id && req.user!.role !== 'admin') { res.status(403).json({ error: '无权删除' }); return; }
    transaction(() => {
      run('UPDATE comments SET parent_id = NULL WHERE parent_id = ?', [comment.id]);
      run('DELETE FROM comments WHERE id = ?', [comment.id]);
      run('UPDATE innovations SET comments_count = MAX(0, comments_count - 1) WHERE id = ?', [comment.innovation_id]);
    });
    res.json({ message: '删除成功' });
  } catch { res.status(500).json({ error: '讨论删除失败' }); }
});

export default router;
