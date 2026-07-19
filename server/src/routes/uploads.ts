import { Router, Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { AuthRequest, authenticateToken } from '../middleware/auth';

const router = Router();

/** 附件存盘目录（server/data/uploads），数据库只存元数据，二进制绝不入库 */
export const UPLOADS_DIR = path.join(__dirname, '../../data/uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

/** 允许的附件扩展名（图片在线预览、PDF 新标签查看、其余下载） */
const ALLOWED_EXT = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp',
  '.pdf',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.txt', '.zip',
]);

const MAX_SIZE = 10 * 1024 * 1024; // 10MB

/** multer 1.x 对非 ASCII 文件名按 latin1 解码，这里还原为 UTF-8，保证中文文件名正常 */
function decodeOriginalName(name: string): string {
  try {
    return Buffer.from(name, 'latin1').toString('utf8');
  } catch {
    return name;
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXT.has(ext)) cb(null, true);
    else cb(new Error('不支持的文件类型'));
  },
});

/** 按存盘文件名安全删除磁盘文件（防路径穿越） */
export function deleteFileByStoredName(storedName: string): void {
  const safe = path.basename(storedName); // 去掉任何目录成分
  if (!safe || safe.includes('..')) return;
  const p = path.join(UPLOADS_DIR, safe);
  if (fs.existsSync(p)) {
    try { fs.unlinkSync(p); } catch (err) { console.error(`[uploads] 删除文件失败: ${p}`, err); }
  }
}

// 上传单个附件（需登录），返回元数据；投稿提交时再把元数据关联到创新
router.post('/', authenticateToken, (req: AuthRequest, res: Response) => {
  upload.single('file')(req, res as any, (err: any) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? '文件不能超过 10MB' : (err.message || '上传失败');
      res.status(400).json({ error: msg });
      return;
    }
    const file = (req as any).file;
    if (!file) { res.status(400).json({ error: '未接收到文件' }); return; }
    const originalName = decodeOriginalName(file.originalname);
    res.json({
      stored_name: file.filename,
      original_name: originalName,
      mime_type: file.mimetype,
      size: file.size,
      url: `/uploads/${file.filename}`,
    });
  });
});

// 删除尚未关联的孤儿文件（投稿前移除附件时调用）
router.delete('/:stored_name', authenticateToken, (req: AuthRequest, res: Response) => {
  try {
    deleteFileByStoredName(String(req.params.stored_name));
    res.json({ message: '已删除' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

export default router;
