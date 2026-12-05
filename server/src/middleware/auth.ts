import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { queryOne } from '../models/database';

export interface AuthRequest extends Request {
  user?: { id: number; username: string; role: string };
}

const attachmentCookie = 'attachment_session';
const cookieOptions = { httpOnly: true, secure: config.isProduction, sameSite: 'strict' as const, path: '/uploads' };

export function issueSession(res: Response, user: { id: number; token_version: number }): string {
  const token = jwt.sign({ id: user.id, version: user.token_version }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '7d' });
  res.cookie(attachmentCookie, token, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
  return token;
}

export function clearAttachmentSession(res: Response): void {
  res.clearCookie(attachmentCookie, cookieOptions);
}

function currentUser(token: string): AuthRequest['user'] {
  let decoded;
  try { decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }); }
  catch { return undefined; }
  if (typeof decoded === 'string' || !Number.isSafeInteger(decoded.id) || decoded.id <= 0 || !Number.isSafeInteger(decoded.version)) return undefined;
  const user = queryOne('SELECT id, username, role, is_active, token_version FROM users WHERE id = ?', [decoded.id]);
  if (!user || user.is_active !== 1 || user.token_version !== decoded.version) return undefined;
  return { id: user.id, username: user.username, role: user.role };
}

export function authenticateToken(req: AuthRequest, res: Response, next: NextFunction): void {
  const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
  try {
    req.user = match ? currentUser(match[1]) : undefined;
    if (!req.user) {
      clearAttachmentSession(res);
      res.status(401).json({ error: '登录无效或已过期，请重新登录' });
      return;
    }
    next();
  } catch (error) { next(error); }
}

export function optionalAuthentication(req: AuthRequest, res: Response, next: NextFunction): void {
  if (req.headers.authorization !== undefined) authenticateToken(req, res, next);
  else next();
}

export function attachmentAuthentication(req: AuthRequest, res: Response, next: NextFunction): void {
  if (req.headers.authorization !== undefined) { authenticateToken(req, res, next); return; }
  const cookie = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${attachmentCookie}=`));
  try {
    if (cookie) req.user = currentUser(cookie.slice(attachmentCookie.length + 1));
    next();
  } catch (error) { next(error); }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'admin') { res.status(403).json({ error: '需要管理员权限' }); return; }
  next();
}

export function requireReviewer(req: AuthRequest, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'admin' && req.user?.role !== 'reviewer') { res.status(403).json({ error: '需要评审员权限' }); return; }
  next();
}
