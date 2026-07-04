import dotenv from 'dotenv';
dotenv.config();

import bcrypt from 'bcryptjs';
import { config } from './config';
import { initDatabase, run, queryOne } from './models/database';

async function seed() {
  console.log('🌱 开始初始化数据...');
  await initDatabase();

  const adminPassword = bcrypt.hashSync(config.adminInitialPassword, 10);
  const existingAdmin = queryOne('SELECT id FROM users WHERE username = ?', ['admin']);
  if (!existingAdmin) {
    run(
      'INSERT INTO users (username, password, display_name, email, department, role) VALUES (?, ?, ?, ?, ?, ?)',
      ['admin', adminPassword, '系统管理员', 'admin@company.com', '信息技术部', 'admin']
    );
    console.log('✅ 已创建管理员账号: admin');
    console.log('   请使用 ADMIN_INITIAL_PASSWORD 配置的密码登录，并尽快修改密码');
  } else {
    console.log('ℹ️  管理员账号已存在，跳过创建');
  }

  if (!config.seedDemoData) {
    console.log('');
    console.log('✅ 初始化完成（未写入演示数据）');
    console.log('   如需演示数据: npm run seed:demo');
    process.exit(0);
    return;
  }

  console.log('📦 写入演示数据...');
  const userPassword = bcrypt.hashSync('user123', 10);
  const demoUsers = [
    ['reviewer', userPassword, '张评审', 'reviewer@company.com', '研发部', 'reviewer'],
    ['zhangsan', userPassword, '张三', 'zhangsan@company.com', '研发部', 'user'],
    ['lisi', userPassword, '李四', 'lisi@company.com', '市场部', 'user'],
    ['wangwu', userPassword, '王五', 'wangwu@company.com', '生产部', 'user'],
  ];

  for (const u of demoUsers) {
    if (!queryOne('SELECT id FROM users WHERE username = ?', [u[0]])) {
      run('INSERT INTO users (username, password, display_name, email, department, role) VALUES (?, ?, ?, ?, ?, ?)', u);
    }
  }

  const innovations = [
    {
      title: '基于AI的智能质检系统',
      summary: '利用计算机视觉和深度学习技术，实现产品质量的自动化检测，替代人工目检环节，提升检测效率和准确率。',
      content: `## 背景\n\n目前公司产品质检主要依赖人工目检，存在效率低、漏检率高、人力成本大等问题。\n\n## 方案概述\n\n引入基于深度学习的视觉检测系统。\n\n## 预期效益\n\n- 检测速度提升300%\n- 漏检率降低至0.1%以下\n- 年节省人力成本约50万元`,
      category: '技术创新', tags: 'AI,质检,计算机视觉', author_id: 3, likes_count: 42, views_count: 256, comments_count: 2,
    },
    {
      title: '无纸化办公流程改造方案',
      summary: '通过电子签章、在线审批和文档管理系统，全面实现办公流程无纸化，降低纸张消耗和审批周期。',
      content: `## 现状分析\n\n公司每年纸张消耗超过200万张。\n\n## 改造方案\n\n1. 电子签章系统\n2. 在线审批平台\n3. 智能文档管理\n\n## 预期收益\n\n- 年节省纸张费用约15万元\n- 审批周期缩短60%`,
      category: '流程优化', tags: '无纸化,流程优化', author_id: 4, likes_count: 35, views_count: 189, comments_count: 1,
    },
    {
      title: '员工创新积分激励体系',
      summary: '建立创新积分制度，将员工的创新贡献量化，与晋升、培训机会和奖金挂钩，激发全员创新活力。',
      content: `## 方案背景\n\n当前缺乏系统性的创新激励机制。\n\n## 积分规则\n\n提交+10分，采纳+50分，落地+100分。`,
      category: '管理改善', tags: '激励,积分', author_id: 5, likes_count: 56, views_count: 312, comments_count: 2,
    },
  ];

  for (const item of innovations) {
    if (!queryOne('SELECT id FROM innovations WHERE title = ?', [item.title])) {
      run(
        'INSERT INTO innovations (title, summary, content, category, tags, author_id, status, likes_count, views_count, comments_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [item.title, item.summary, item.content, item.category, item.tags, item.author_id, 'approved', item.likes_count, item.views_count, item.comments_count]
      );
    }
  }

  console.log('');
  console.log('✅ 演示数据初始化完成');
  console.log('📋 演示账号: admin / (ADMIN_INITIAL_PASSWORD) | zhangsan / user123');
  process.exit(0);
}

seed().catch(err => { console.error('初始化失败:', err); process.exit(1); });
