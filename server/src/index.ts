import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { config, validateProductionConfig } from './config';
import { initDatabase } from './models/database';
import { apiLimiter } from './middleware/rateLimit';

import authRoutes from './routes/auth';
import innovationRoutes from './routes/innovations';
import commentRoutes from './routes/comments';
import adminRoutes from './routes/admin';
import aiRoutes from './routes/ai';
import uploadsRoutes, { UPLOADS_DIR } from './routes/uploads';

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
      if (!origin || config.corsOrigins.length === 0) {
        callback(null, true);
        return;
      }
      if (config.corsOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  }));

  app.use(express.json({ limit: config.bodyLimit }));
  app.use(express.urlencoded({ extended: true, limit: config.bodyLimit }));
  app.use('/api', apiLimiter);

  app.get('/api/health', (_req, res) => {
    const dbPath = path.join(__dirname, '../data/innovation.db');
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      env: config.nodeEnv,
      host: config.host,
      port: config.port,
      database: fs.existsSync(dbPath) ? 'connected' : 'missing',
    });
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

  // 附件静态访问（随机 UUID 文件名，配合详情页公开访问）
  app.use('/uploads', express.static(UPLOADS_DIR), (_req, res) => {
    res.status(404).json({ error: '附件不存在或已被删除' });
  });

  const clientDist = path.join(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else if (config.isProduction) {
    console.warn('⚠️  未找到 client/dist，请先执行: cd client && npm run build');
  }

  app.listen(config.port, config.host, () => {
    console.log(`🚀 创新规划建议库 [${config.nodeEnv}] http://${config.host}:${config.port}`);
    if (!config.allowRegistration) {
      console.log('ℹ️  公开注册已关闭，请由管理员在后台创建用户');
    }
  });
}

main().catch(err => {
  console.error('启动失败:', err);
  process.exit(1);
});
