import { Router, Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { AuthRequest, authenticateToken, attachmentAuthentication } from '../middleware/auth';
import { queryAll, queryOne, run } from '../models/database';
import { canReadProject } from '../utils/projectAccess';

const router = Router();
export const UPLOADS_DIR = path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '../../data'), 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.zip': 'application/zip',
  '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel', '.ppt': 'application/vnd.ms-powerpoint',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const storedNamePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.[a-z0-9]+$/i;

function originalName(name: string): string {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return path.basename(decoded.includes('\ufffd') ? name : decoded).replace(/[\x00-\x1f\x7f]/g, '');
}

function validSignature(filePath: string, extension: string): boolean {
  if (extension === '.txt') return true;
  const header = Buffer.alloc(12);
  const descriptor = fs.openSync(filePath, 'r');
  try { fs.readSync(descriptor, header, 0, header.length, 0); }
  finally { fs.closeSync(descriptor); }
  if (extension === '.png') return header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (extension === '.jpg' || extension === '.jpeg') return header.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (extension === '.gif') return ['GIF87a', 'GIF89a'].includes(header.subarray(0, 6).toString());
  if (extension === '.webp') return header.subarray(0, 4).toString() === 'RIFF' && header.subarray(8, 12).toString() === 'WEBP';
  if (extension === '.pdf') return header.subarray(0, 5).toString() === '%PDF-';
  if (['.doc', '.xls', '.ppt'].includes(extension)) return header.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'));
  return ['504b0304', '504b0506', '504b0708'].includes(header.subarray(0, 4).toString('hex'));
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, UPLOADS_DIR),
    filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
  fileFilter: (_req, file, callback) => {
    const name = originalName(file.originalname);
    if (!name || name.length > 200 || !MIME[path.extname(name).toLowerCase()]) callback(new Error('文件名过长或文件类型不受支持'));
    else callback(null, true);
  },
});

export function deleteFileByStoredName(storedName: string): void {
  if (!storedNamePattern.test(storedName) || queryOne('SELECT id FROM attachments WHERE stored_name = ?', [storedName])) return;
  run('DELETE FROM uploaded_files WHERE stored_name = ?', [storedName]);
  try { fs.unlinkSync(path.join(UPLOADS_DIR, storedName)); }
  catch (error: any) { if (error.code !== 'ENOENT') throw error; }
}

export function ownedUploads(value: unknown, userId: number): any[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 5) return null;
  const names = new Set<string>();
  const records = [];
  for (const item of value) {
    if (!item || typeof item.stored_name !== 'string' || names.has(item.stored_name) || !storedNamePattern.test(item.stored_name)) return null;
    names.add(item.stored_name);
    const record = queryOne('SELECT * FROM uploaded_files WHERE stored_name = ? AND user_id = ?', [item.stored_name, userId]);
    if (!record || queryOne('SELECT id FROM attachments WHERE stored_name = ?', [item.stored_name]) || !fs.existsSync(path.join(UPLOADS_DIR, item.stored_name))) return null;
    records.push(record);
  }
  return records;
}

router.post('/', authenticateToken, (req: AuthRequest, res: Response) => {
  upload.single('file')(req, res, (error: any) => {
    if (error) { res.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? '文件不能超过 10MB' : '文件类型、名称或上传数量无效' }); return; }
    const file = req.file;
    if (!file) { res.status(400).json({ error: '未接收到文件' }); return; }
    try {
      const extension = path.extname(file.filename).toLowerCase();
      if (!validSignature(file.path, extension)) {
        fs.unlinkSync(file.path);
        res.status(400).json({ error: '文件内容与扩展名不匹配' }); return;
      }
      const name = originalName(file.originalname);
      run('INSERT INTO uploaded_files (stored_name, user_id, original_name, mime_type, size) VALUES (?, ?, ?, ?, ?)',
        [file.filename, req.user!.id, name, MIME[extension], file.size]);
      res.json({ stored_name: file.filename, original_name: name, mime_type: MIME[extension], size: file.size, url: `/uploads/${file.filename}` });
    } catch {
      try { fs.unlinkSync(file.path); } catch {}
      res.status(500).json({ error: '附件保存失败，请重试' });
    }
  });
});

router.delete('/:stored_name', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    const name = String(req.params.stored_name);
    const record = queryOne('SELECT user_id FROM uploaded_files WHERE stored_name = ?', [name]);
    if (!record || record.user_id !== req.user!.id) { res.status(404).json({ error: '附件不存在或无权访问' }); return; }
    if (queryOne('SELECT id FROM attachments WHERE stored_name = ?', [name])) { res.status(409).json({ error: '附件已关联项目，请在项目中操作' }); return; }
    deleteFileByStoredName(name);
    res.json({ message: '已删除' });
  } catch { res.status(500).json({ error: '附件删除失败' }); }
});

export const attachmentRoutes = Router();
attachmentRoutes.get('/:stored_name', attachmentAuthentication, (req: AuthRequest, res: Response) => {
  const name = String(req.params.stored_name);
  if (!storedNamePattern.test(name)) { res.status(404).json({ error: '附件不存在或无权访问' }); return; }
  const projects = queryAll('SELECT i.id, i.author_id, i.status, a.original_name FROM attachments a JOIN innovations i ON i.id = a.innovation_id WHERE a.stored_name = ?', [name]);
  const uploadRecord = projects.length ? null : queryOne('SELECT * FROM uploaded_files WHERE stored_name = ?', [name]);
  const allowed = projects.length ? projects.every(project => canReadProject(project, req.user)) : uploadRecord && req.user?.id === uploadRecord.user_id;
  if (!allowed) { res.status(404).json({ error: '附件不存在或无权访问' }); return; }
  const extension = path.extname(name).toLowerCase();
  const filePath = path.join(UPLOADS_DIR, name);
  if (!MIME[extension] || !fs.existsSync(filePath)) { res.status(404).json({ error: '附件不存在或已被删除' }); return; }
  const displayName = projects[0]?.original_name || uploadRecord.original_name;
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.attachment(displayName);
  res.type(MIME[extension]);
  if (MIME[extension].startsWith('image/') || extension === '.pdf') {
    res.setHeader('Content-Disposition', String(res.getHeader('Content-Disposition')).replace(/^attachment/, 'inline'));
  }
  res.sendFile(filePath, error => {
    if (error && !res.headersSent) res.status(404).json({ error: '附件不存在或已被删除' });
  });
});
attachmentRoutes.use((_req, res) => { res.status(404).json({ error: '附件不存在或已被删除' }); });

export default router;
