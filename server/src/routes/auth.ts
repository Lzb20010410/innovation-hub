import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { queryOne, run } from '../models/database';
import { AuthRequest, authenticateToken, issueSession, clearAttachmentSession } from '../middleware/auth';
import { config } from '../config';
import { validatePassword } from '../utils/password';
import { profileInput, validUsername } from '../utils/userInput';
import { loginLimiter, registerLimiter } from '../middleware/rateLimit';

const router = Router();

router.post('/register', registerLimiter, (req: AuthRequest, res: Response) => {
  try {
    if (!config.allowRegistration) {
      res.status(403).json({ error: '系统未开放公开注册，请联系管理员创建账号' });
      return;
    }

    const { username, password } = req.body || {};
    const profile = profileInput(req.body);
    if (!validUsername(username) || !profile) {
      res.status(400).json({ error: '用户名需为 3–50 位字母、数字或 _.-，姓名、邮箱或部门格式无效' }); return;
    }
    const { display_name, email, department } = profile;

    const pwdError = validatePassword(password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const existing = queryOne('SELECT id FROM users WHERE username = ?', [username]);
    if (existing) {
      res.status(400).json({ error: '用户名已存在' });
      return;
    }

    const hashedPassword = bcrypt.hashSync(password, 10);
    const { lastId } = run(
      'INSERT INTO users (username, password, display_name, email, department) VALUES (?, ?, ?, ?, ?)',
      [username, hashedPassword, display_name, email || null, department || null]
    );
    const token = issueSession(res, { id: lastId, token_version: 0 });
    res.json({ token, user: { id: lastId, username, display_name, email, department, role: 'user' } });
  } catch (err: any) {
    res.status(500).json({ error: '注册失败，请稍后重试' });
  }
});

router.post('/login', loginLimiter, (req: AuthRequest, res: Response) => {
  try {
    const { username, password } = req.body;
    if (typeof username !== 'string' || !username.trim() || username.length > 50 || typeof password !== 'string' || !password || Buffer.byteLength(password, 'utf8') > 72) {
      res.status(400).json({ error: '请输入用户名和密码' });
      return;
    }
    const user = queryOne('SELECT * FROM users WHERE username = ?', [username]);
    if (!user || user.is_active !== 1 || !bcrypt.compareSync(password, user.password)) {
      res.status(401).json({ error: '用户名或密码错误' });
      return;
    }
    const token = issueSession(res, user);
    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        display_name: user.display_name,
        email: user.email,
        department: user.department,
        role: user.role,
        avatar: user.avatar,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: '登录失败，请稍后重试' });
  }
});

router.get('/me', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const user = queryOne(
      'SELECT id, username, display_name, email, department, role, avatar, created_at FROM users WHERE id = ?',
      [req.user!.id]
    );
    if (!user) { res.status(404).json({ error: '用户不存在' }); return; }
    res.json(user);
  } catch (err: any) {
    res.status(500).json({ error: '账号操作失败，请稍后重试' });
  }
});

router.put('/profile', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const previous = queryOne('SELECT display_name, email, department FROM users WHERE id = ?', [req.user!.id]);
    const profile = profileInput(req.body, previous);
    if (!profile) { res.status(400).json({ error: '姓名、邮箱或部门格式无效' }); return; }
    run('UPDATE users SET display_name = ?, email = ?, department = ? WHERE id = ?', [profile.display_name, profile.email, profile.department, req.user!.id]);
    const user = queryOne(
      'SELECT id, username, display_name, email, department, role, avatar FROM users WHERE id = ?',
      [req.user!.id]
    );
    res.json(user);
  } catch (err: any) {
    res.status(500).json({ error: '账号操作失败，请稍后重试' });
  }
});

router.put('/change-password', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const { old_password, new_password } = req.body;
    const pwdError = validatePassword(new_password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }
    const user = queryOne('SELECT password FROM users WHERE id = ?', [req.user!.id]);
    if (typeof old_password !== 'string' || !bcrypt.compareSync(old_password, user.password)) {
      res.status(400).json({ error: '原密码错误' });
      return;
    }
    run('UPDATE users SET password = ?, token_version = token_version + 1 WHERE id = ?', [bcrypt.hashSync(new_password, 10), req.user!.id]);
    clearAttachmentSession(res);
    res.json({ message: '密码修改成功，请重新登录' });
  } catch (err: any) {
    res.status(500).json({ error: '账号操作失败，请稍后重试' });
  }
});

router.post('/logout', authenticateToken, (req: AuthRequest, res: Response) => {
  run('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [req.user!.id]);
  clearAttachmentSession(res);
  res.json({ message: '已退出登录' });
});

export default router;
