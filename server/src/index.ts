import dotenv from 'dotenv';
dotenv.config();

import express, { ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { config, validateProductionConfig } from './config';
import { initDatabase, queryOne, closeDatabase } from './models/database';
import { apiLimiter } from './middleware/rateLimit';

import authRoutes from './routes/auth';
import innovationRoutes from './routes/innovations';
import commentRoutes from './routes/comments';
import adminRoutes from './routes/admin';
import aiRoutes from './routes/ai';
import uploadsRoutes, { attachmentRoutes } from './routes/uploads';

async function main() {
  validateProductionConfig();
  await initDatabase();

  // 确保 logs 目录存在（PM2 与应用日志写入前创建）
  const logsDir = path.join(__dirname, '../logs');
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }

  const app = express();

  app.use(helmet({
    contentSecurityPolicy: config.isProduction ? undefined : false,
  }));

  app.use(cors({
    origin: (origin, callback) => {
      callback(null, !origin || config.corsOrigins.includes(origin));
    },
    credentials: true,
  }));

  app.use(express.json({ limit: config.bodyLimit }));
  app.use(express.urlencoded({ extended: true, limit: config.bodyLimit }));
  app.use('/api', apiLimiter);

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (queryOne('SELECT 1 AS healthy')?.healthy !== 1) throw new Error('Database unavailable');
      res.json({ status: 'ok', database: 'connected' });
    } catch { res.status(503).json({ status: 'unavailable', database: 'unavailable' }); }
  });

  app.get('/api/config/public', (_req, res) => {
    res.json({
      allowRegistration: config.allowRegistration,
      appName: '创新规划建议库',
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/innovations', innovationRoutes);
  app.use('/api/comments', commentRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/uploads', uploadsRoutes);
  app.use('/api', (_req, res) => { res.status(404).json({ error: '接口不存在' }); });

  app.use('/uploads', attachmentRoutes);

  const clientDist = path.join(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else if (config.isProduction) {
    console.warn('⚠️  未找到 client/dist，请先执行: cd client && npm run build');
  }

  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) { next(error); return; }
    const status = error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400 : 500;
    if (status === 500) console.error('请求处理失败');
    res.status(status).json({ error: status === 413 ? '请求内容过大' : status === 400 ? '请求 JSON 格式无效' : '服务器暂时无法处理请求' });
  };
  app.use(errorHandler);

  const server = app.listen(config.port, config.host, () => {
    console.log(`🚀 创新规划建议库 [${config.nodeEnv}] http://${config.host}:${config.port}`);
    if (!config.allowRegistration) {
      console.log('ℹ️  公开注册已关闭，请由管理员在后台创建用户');
    }
  });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => { server.closeAllConnections(); process.exit(1); }, 20000);
    deadline.unref();
    server.close(() => { clearTimeout(deadline); closeDatabase(); process.exit(0); });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch(err => {
  console.error('启动失败:', err);
  process.exit(1);
});
