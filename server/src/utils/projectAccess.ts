import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { queryOne } from '../models/database';

export interface ProjectAccess {
  id: number;
  author_id: number;
  status: string;
}

export function canReadProject(project: ProjectAccess, user: AuthRequest['user']): boolean {
  return project.status === 'approved' || !!user && (
    user.id === project.author_id || user.role === 'admin' ||
    user.role === 'reviewer' && ['pending', 'rejected'].includes(project.status)
  );
}

export function readableProject(id: string | string[], req: AuthRequest, res: Response): any | null {
  const project = typeof id === 'string' && /^[1-9]\d*$/.test(id)
    ? queryOne('SELECT * FROM innovations WHERE id = ?', [id]) : null;
  if (!project || !canReadProject(project, req.user)) {
    res.status(404).json({ error: '项目不存在或无权访问' });
    return null;
  }
  return project;
}
