import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { queryOne, run } from '../models/database';
import { AuthRequest, authenticateToken } from '../middleware/auth';
import { config } from '../config';
import { validatePassword } from '../utils/password';
import { loginLimiter, registerLimiter } from '../middleware/rateLimit';

const router = Router();

router.post('/register', registerLimiter, (req: AuthRequest, res: Response) => {
  try {
    if (!config.allowRegistration) {
      res.status(403).json({ error: '系统未开放公开注册，请联系管理员创建账号' });
      return;
    }

    const { username, password, display_name, email, department } = req.body;
    if (!username || !password || !display_name) {
      res.status(400).json({ error: '用户名、密码和显示名称为必填项' });
      return;
    }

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
    const token = jwt.sign({ id: lastId, username, role: 'user' }, config.jwtSecret, { expiresIn: '7d' });
    res.json({ token, user: { id: lastId, username, display_name, email, department, role: 'user' } });
  } catch (err: any) {
    res.status(500).json({ error: '注册失败: ' + err.message });
  }
});

router.post('/login', loginLimiter, (req: AuthRequest, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      res.status(400).json({ error: '请输入用户名和密码' });
      return;
    }
    const user = queryOne('SELECT * FROM users WHERE username = ?', [username]);
    if (!user || !bcrypt.compareSync(password, user.password)) {
      res.status(401).json({ error: '用户名或密码错误' });
      return;
    }
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      config.jwtSecret,
      { expiresIn: '7d' }
    );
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
    res.status(500).json({ error: '登录失败: ' + err.message });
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
    res.status(500).json({ error: err.message });
  }
});

router.put('/profile', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const { display_name, email, department, avatar } = req.body;
    run(
      'UPDATE users SET display_name = COALESCE(?, display_name), email = COALESCE(?, email), department = COALESCE(?, department), avatar = COALESCE(?, avatar) WHERE id = ?',
      [display_name, email, department, avatar, req.user!.id]
    );
    const user = queryOne(
      'SELECT id, username, display_name, email, department, role, avatar FROM users WHERE id = ?',
      [req.user!.id]
    );
    res.json(user);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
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
    if (!bcrypt.compareSync(old_password, user.password)) {
      res.status(400).json({ error: '原密码错误' });
      return;
    }
    run('UPDATE users SET password = ? WHERE id = ?', [bcrypt.hashSync(new_password, 10), req.user!.id]);
    res.json({ message: '密码修改成功' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
