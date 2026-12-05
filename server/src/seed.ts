import dotenv from 'dotenv';
dotenv.config();

import bcrypt from 'bcryptjs';
import { config, validateProductionConfig } from './config';
import { initDatabase, run, queryOne } from './models/database';
import { validatePassword } from './utils/password';

/** 生成相对当前时间的本地时间字符串（YYYY-MM-DD HH:MM:SS），用于铺开演示数据时间 */
function daysAgo(n: number, hour = 10, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, minute, 0, 0);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

async function seed() {
  validateProductionConfig();
  if (!config.adminInitialPassword.trim() || ['admin123', '请设置强密码', '请替换为随机字符串'].includes(config.adminInitialPassword.trim()) || validatePassword(config.adminInitialPassword)) {
    throw new Error('请配置符合密码策略的 ADMIN_INITIAL_PASSWORD，不可使用默认值或模板占位值');
  }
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
    ['chenjing', userPassword, '陈静', 'chenjing@company.com', '质量部', 'user'],
    ['zhaolei', userPassword, '赵磊', 'zhaolei@company.com', '信息技术部', 'user'],
    ['sunna', userPassword, '孙娜', 'sunna@company.com', '人力资源部', 'user'],
  ];

  for (const u of demoUsers) {
    if (!queryOne('SELECT id FROM users WHERE username = ?', [u[0]])) {
      run('INSERT INTO users (username, password, display_name, email, department, role) VALUES (?, ?, ?, ?, ?, ?)', u);
    }
  }

  // 用户名 -> id 映射，避免硬编码自增 id
  const uid = (username: string): number => queryOne('SELECT id FROM users WHERE username = ?', [username])?.id;

  // 重置创新域数据（保留用户与分类），保证评论数与真实评论一致
  console.log('🧹 重置创新演示数据（保留用户与分类）...');
  run('DELETE FROM likes');
  run('DELETE FROM favorites');
  run('DELETE FROM comments');
  run('DELETE FROM notifications');
  run('DELETE FROM attachments');
  run('DELETE FROM innovations');

  interface Item {
    title: string; summary: string; content: string; category: string; tags: string;
    author: string; status: string; likes: number; views: number; days: number;
    reject?: string;
  }

  const innovations: Item[] = [
    {
      title: '基于AI视觉的智能质检系统',
      summary: '利用计算机视觉和深度学习技术，实现产品外观缺陷的自动化检测，替代人工目检环节，提升检测效率与准确率。',
      content: `## 问题描述\n\n目前产线质检主要依赖人工目检，存在效率低、漏检率高、人力成本大、标准不统一等问题，夜班时段尤为突出。\n\n## 解决方案\n\n1. 在关键工位部署工业相机与光源，采集产品图像\n2. 基于深度学习训练缺陷检测模型（划痕、缺料、色差等）\n3. 与产线 PLC 联动，自动剔除不良品并留存图像溯源\n\n## 预期效益\n\n- 检测速度提升约 300%，单件检测 < 0.5s\n- 漏检率降低至 0.1% 以下\n- 年节省人力成本约 50 万元`,
      category: '技术创新', tags: 'AI,计算机视觉,质检', author: 'chenjing', status: 'approved', likes: 86, views: 1240, days: 2,
    },
    {
      title: '员工创新积分激励体系',
      summary: '建立创新积分制度，将员工的创新贡献量化，与晋升、培训机会和年度评优挂钩，激发全员创新活力。',
      content: `## 问题描述\n\n当前创新贡献缺乏量化认可，员工"提了也白提"，参与热情逐渐下降。\n\n## 解决方案\n\n- 提交建议 +10 分，审核通过 +50 分，落地见效 +100 分\n- 积分可兑换培训名额、书籍、假期，并纳入年度评优\n- 每季度公布"创新之星"榜单\n\n## 预期效益\n\n- 建议提交量提升 50% 以上\n- 形成"人人可创新"的文化氛围`,
      category: '管理改善', tags: '激励,积分,创新文化', author: 'sunna', status: 'approved', likes: 73, views: 980, days: 12,
    },
    {
      title: '生产数据中台建设方案',
      summary: '打通 MES、ERP、WMS 等系统数据，建设统一数据中台，为经营分析和决策提供实时、一致的数据支撑。',
      content: `## 问题描述\n\n各业务系统数据孤岛严重，报表口径不一致，管理层难以获得实时、可信的经营数据。\n\n## 解决方案\n\n1. 搭建数据采集与清洗链路，统一主数据\n2. 建设主题数据仓库（生产、质量、供应链）\n3. 提供 BI 自助看板与移动端经营驾驶舱\n\n## 预期效益\n\n- 报表产出周期从 3 天缩短到实时\n- 数据口径统一，减少跨部门核对成本`,
      category: '数字化转型', tags: '数据中台,大数据,BI', author: 'zhaolei', status: 'approved', likes: 64, views: 890, days: 4,
    },
    {
      title: '仓储智能调度与库存优化',
      summary: '引入库位优化算法与安全库存模型，降低库存积压，提升拣货效率与仓储空间利用率。',
      content: `## 问题描述\n\n仓库库位分配依赖经验，热销品存放偏远，拣货路径长；部分物料长期积压占用资金。\n\n## 解决方案\n\n- 按周转率动态调整库位（ABC 分类）\n- 建立安全库存与补货预警模型\n- 拣货路径智能规划\n\n## 预期效益\n\n- 拣货效率提升 30%\n- 库存资金占用降低 15%`,
      category: '降本增效', tags: '仓储,库存,调度', author: 'wangwu', status: 'approved', likes: 52, views: 640, days: 6,
    },
    {
      title: '无纸化办公流程改造方案',
      summary: '通过电子签章、在线审批和文档管理系统，全面实现办公流程无纸化，降低纸张消耗并缩短审批周期。',
      content: `## 问题描述\n\n公司每年纸张消耗超过 200 万张，线下签字流转慢，文件归档查找困难。\n\n## 解决方案\n\n1. 上线电子签章与合同在线签署\n2. 审批流程全面线上化\n3. 建立统一的智能文档管理与检索\n\n## 预期效益\n\n- 年节省纸张与打印费用约 15 万元\n- 审批周期缩短 60%`,
      category: '流程优化', tags: '无纸化,电子签章,流程优化', author: 'lisi', status: 'approved', likes: 47, views: 720, days: 9,
    },
    {
      title: '厂区能耗实时监测与预警平台',
      summary: '在重点用能设备部署智能电表与传感器，实时监测水电气能耗，异常自动预警，助力节能减排。',
      content: `## 问题描述\n\n能耗数据靠人工抄表、按月统计，无法及时发现跑冒滴漏与异常用能。\n\n## 解决方案\n\n- 部署物联网智能表计，分钟级采集\n- 分车间、分设备能耗看板\n- 设定阈值，异常用能自动告警\n\n## 预期效益\n\n- 年综合能耗降低 8%\n- 异常用能发现时效从月级到分钟级`,
      category: '安全环保', tags: '能耗,物联网,节能减排', author: 'wangwu', status: 'approved', likes: 41, views: 520, days: 18,
    },
    {
      title: '智能客服知识库自助门户',
      summary: '搭建面向客户的自助知识库与智能问答门户，沉淀常见问题，降低客服重复咨询压力。',
      content: `## 问题描述\n\n客服 70% 的咨询为重复性问题，人工响应慢，客户等待时间长。\n\n## 解决方案\n\n- 梳理高频问题，建设结构化知识库\n- 提供智能检索与问答机器人\n- 复杂问题一键转人工\n\n## 预期效益\n\n- 自助解决率达 50% 以上\n- 客服人均处理量提升 40%`,
      category: '产品创意', tags: '客服,知识库,自助服务', author: 'zhangsan', status: 'approved', likes: 38, views: 460, days: 15,
    },
    {
      title: '设备预测性维护物联网方案',
      summary: '通过振动、温度传感器采集设备运行数据，基于模型预测故障，变"事后维修"为"预测性维护"。',
      content: `## 问题描述\n\n关键设备故障停机造成产线停摆，传统定期保养既可能过度也可能不足。\n\n## 解决方案\n\n- 加装振动/温度传感器，实时采集运行数据\n- 建立设备健康度评估与故障预测模型\n- 生成保养与备件建议\n\n## 预期效益\n\n- 非计划停机减少 40%\n- 维护成本降低 20%`,
      category: '技术创新', tags: '物联网,预测维护,传感器', author: 'zhaolei', status: 'approved', likes: 33, views: 410, days: 27,
    },
    {
      title: '采购比价自动化机器人',
      summary: '用 RPA 自动抓取多家供应商报价并生成比价表，减少采购员重复劳动，提升议价能力。',
      content: `## 问题描述\n\n采购比价靠人工逐个询价、手动整理 Excel，耗时且易出错。\n\n## 解决方案\n\n- RPA 自动登录供应商平台抓取报价\n- 自动生成多维度比价分析表\n- 异常价格波动提醒\n\n## 预期效益\n\n- 比价周期从 2 天缩短到 2 小时\n- 采购成本平均下降 3%`,
      category: '降本增效', tags: 'RPA,采购,自动化', author: 'lisi', status: 'approved', likes: 29, views: 380, days: 21,
    },
    {
      title: '跨部门审批流一键会签优化',
      summary: '重构跨部门审批流程，支持并行会签与超时自动提醒，避免流程在单一节点积压。',
      content: `## 问题描述\n\n跨部门审批串行流转，一个节点卡顿全流程停滞，平均周期长达一周。\n\n## 解决方案\n\n- 串行改并行会签，缩短关键路径\n- 节点超时自动催办与升级\n- 审批进度可视化\n\n## 预期效益\n\n- 审批平均周期从 5 天降至 1 天\n- 流程透明度显著提升`,
      category: '流程优化', tags: '审批,会签,协同', author: 'zhangsan', status: 'approved', likes: 25, views: 310, days: 24,
    },
    {
      title: '新员工导师制与知识图谱',
      summary: '为新员工匹配业务导师，并结合岗位知识图谱定制学习路径，缩短新人上手周期。',
      content: `## 问题描述\n\n新员工上手慢，依赖"口口相传"，关键岗位知识沉淀在个人手里。\n\n## 解决方案\n\n- 建立导师匹配与带教考核机制\n- 梳理岗位知识图谱与学习路径\n- 30/60/90 天成长里程碑\n\n## 预期效益\n\n- 新人独立上岗周期缩短 30%\n- 关键知识资产化`,
      category: '管理改善', tags: '导师制,知识管理,人才培养', author: 'sunna', status: 'approved', likes: 22, views: 290, days: 38,
    },
    {
      title: '移动端安全巡检打卡小程序',
      summary: '开发移动端巡检小程序，扫码定位打卡、隐患拍照上报，实现安全巡检闭环管理。',
      content: `## 问题描述\n\n安全巡检靠纸质记录，易漏检、难追溯，隐患整改缺乏闭环跟踪。\n\n## 解决方案\n\n- 巡检点扫码打卡，GPS 定位防作假\n- 隐患拍照上报，自动派单整改\n- 整改闭环与统计分析\n\n## 预期效益\n\n- 巡检覆盖率提升至 100%\n- 隐患整改闭环率提升 50%`,
      category: '数字化转型', tags: '小程序,巡检,移动办公', author: 'chenjing', status: 'approved', likes: 18, views: 240, days: 32,
    },
    {
      title: '办公区绿植与休憩角改造',
      summary: '在办公区增设绿植与员工休憩角，改善办公环境，缓解工作疲劳，提升员工幸福感。',
      content: `## 问题描述\n\n办公区环境单调，缺乏放松交流空间，员工反馈工作疲劳感强。\n\n## 解决方案\n\n- 增设绿植墙与空气净化植物\n- 打造 2 处休憩交流角\n- 配置饮水机、咖啡角\n\n## 预期效益\n\n- 提升员工满意度与归属感\n- 营造更具活力的办公氛围`,
      category: '其他', tags: '办公环境,员工关怀', author: 'lisi', status: 'approved', likes: 15, views: 180, days: 45,
    },
    {
      title: '客户反馈驱动的需求池管理',
      summary: '建立统一的客户需求池，将销售、客服收集的反馈结构化沉淀，按价值优先级驱动产品迭代。',
      content: `## 问题描述\n\n客户需求散落在销售、客服、邮件各处，产品规划缺乏统一依据，常凭感觉排期。\n\n## 解决方案\n\n- 统一需求收集入口与分类标签\n- 按客户价值、影响面打分排序\n- 需求状态对产品与客户透明\n\n## 预期效益\n\n- 需求响应更贴合市场\n- 减少重复与低价值开发`,
      category: '产品创意', tags: '需求管理,客户反馈,产品迭代', author: 'zhangsan', status: 'pending', likes: 6, views: 88, days: 1,
    },
    {
      title: '基于大模型的合同智能审查',
      summary: '引入大语言模型辅助合同条款审查，自动识别风险条款与缺失要素，提升法务审查效率。',
      content: `## 问题描述\n\n合同审查依赖法务逐字阅读，量大时响应慢，部分风险条款易遗漏。\n\n## 解决方案\n\n- 用大模型初筛风险条款并标注依据\n- 内置公司合同模板与风险清单\n- 法务复核确认后出具意见\n\n## 预期效益\n\n- 合同初审效率提升 60%\n- 风险条款漏检率下降`,
      category: '技术创新', tags: '大模型,LLM,合同法务', author: 'zhaolei', status: 'pending', likes: 9, views: 132, days: 2,
    },
    {
      title: '会议精简与高效协作规范',
      summary: '推行会议准入、时长上限与会后行动项机制，减少低效会议，释放员工专注工作时间。',
      content: `## 问题描述\n\n会议过多过长，部分会议无明确议题与结论，挤占大量有效工作时间。\n\n## 解决方案\n\n- 无议程不开会，默认 30 分钟上限\n- 会后必须输出行动项与负责人\n- 推行"无会日"与异步协作\n\n## 预期效益\n\n- 人均会议时长减少 30%\n- 提升深度工作时间占比`,
      category: '降本增效', tags: '会议,协作,效率', author: 'sunna', status: 'pending', likes: 4, views: 65, days: 3,
    },
    {
      title: '报销流程OCR自动识别录入',
      summary: '通过 OCR 自动识别发票信息并预填报销单，减少手工录入，降低财务审核退回率。',
      content: `## 问题描述\n\n报销需手工录入发票信息，易出错，财务审核退回率高，报销周期长。\n\n## 解决方案\n\n- OCR 识别发票抬头、金额、税号\n- 自动校验发票真伪与重复报销\n- 预填报销单，一键提交\n\n## 预期效益\n\n- 报销录入时间减少 70%\n- 审核退回率下降 50%`,
      category: '流程优化', tags: 'OCR,报销,财务', author: 'wangwu', status: 'draft', likes: 0, views: 12, days: 5,
    },
    {
      title: '弹性办公与远程协作试点方案',
      summary: '在职能部门试点弹性上下班与每周一天远程办公，提升工作灵活性与员工满意度。',
      content: `## 问题描述\n\n固定工时通勤压力大，部分可远程岗位缺乏灵活安排。\n\n## 解决方案\n\n- 职能部门试点弹性上下班\n- 每周一天远程办公\n- 配套远程协作工具与目标管理\n\n## 预期效益\n\n- 提升员工满意度与留存\n- 吸引更广泛人才`,
      category: '管理改善', tags: '弹性办公,远程协作', author: 'sunna', status: 'rejected', likes: 8, views: 150, days: 10,
      reject: '目前生产一线岗位占比较高，全面弹性办公条件尚不成熟。建议先在职能部门小范围试点，形成可量化数据后再提交更具体的推广方案。',
    },
  ];

  const reviewerId = uid('reviewer');
  let inserted = 0;
  for (const item of innovations) {
    const isReviewed = item.status === 'approved' || item.status === 'rejected';
    run(
      `INSERT INTO innovations (title, summary, content, category, tags, author_id, status, likes_count, views_count, comments_count, reject_reason, reviewer_id, reviewed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      [
        item.title, item.summary, item.content, item.category, item.tags,
        uid(item.author), item.status, item.likes, item.views,
        item.reject || null,
        isReviewed ? reviewerId : null,
        isReviewed ? daysAgo(Math.max(item.days - 1, 0), 15) : null,
        daysAgo(item.days, 9 + (inserted % 8), (inserted * 7) % 60),
      ]
    );
    inserted++;
  }
  console.log(`✅ 已写入 ${inserted} 条创新建议`);

  // 真实评论，让评论区"活"起来，且 comments_count 与实际一致
  const commentsData: Array<{ title: string; user: string; content: string; days: number }> = [
    { title: '基于AI视觉的智能质检系统', user: 'zhangsan', content: '我们车间正好在推这个项目，图像采集的光源方案很关键，建议先做小批量验证。', days: 2 },
    { title: '基于AI视觉的智能质检系统', user: 'wangwu', content: '支持！夜班漏检确实是痛点，期待尽快落地。', days: 1 },
    { title: '基于AI视觉的智能质检系统', user: 'reviewer', content: '方案比较完整，建议补充模型迭代和误检复核机制。', days: 1 },
    { title: '员工创新积分激励体系', user: 'lisi', content: '积分能兑换培训名额这个设计很赞，会让大家更有动力。', days: 10 },
    { title: '员工创新积分激励体系', user: 'chenjing', content: '建议积分规则再细化一下团队协作场景的分配。', days: 9 },
    { title: '生产数据中台建设方案', user: 'zhaolei', content: '数据口径统一是最大价值，之前跨部门对数太痛苦了。', days: 3 },
    { title: '生产数据中台建设方案', user: 'wangwu', content: '希望移动端驾驶舱能优先上线，管理层最需要。', days: 2 },
    { title: '无纸化办公流程改造方案', user: 'sunna', content: '电子签章上线后，合同流转确实快了很多。', days: 8 },
    { title: '仓储智能调度与库存优化', user: 'lisi', content: 'ABC 分类调库位很实用，我们行业都这么干。', days: 5 },
    { title: '厂区能耗实时监测与预警平台', user: 'zhaolei', content: '分钟级采集能发现很多以前看不见的浪费，支持。', days: 16 },
    { title: '智能客服知识库自助门户', user: 'sunna', content: '知识库要安排专人持续运营，不然很快就会过时。', days: 14 },
    { title: '设备预测性维护物联网方案', user: 'wangwu', content: '关键设备非计划停机确实是我们的心头大患。', days: 25 },
    { title: '客户反馈驱动的需求池管理', user: 'lisi', content: '强烈支持，客户需求现在太分散了，经常丢。', days: 1 },
  ];

  let commentCount = 0;
  for (const c of commentsData) {
    const innov = queryOne('SELECT id FROM innovations WHERE title = ?', [c.title]);
    const userId = uid(c.user);
    if (innov && userId) {
      run('INSERT INTO comments (innovation_id, user_id, content, created_at) VALUES (?, ?, ?, ?)',
        [innov.id, userId, c.content, daysAgo(c.days, 14, (commentCount * 13) % 60)]);
      commentCount++;
    }
  }
  // 同步 comments_count 与真实评论数
  run(`UPDATE innovations SET comments_count = (SELECT COUNT(*) FROM comments WHERE comments.innovation_id = innovations.id)`);
  console.log(`✅ 已写入 ${commentCount} 条真实评论`);

  // 为待审核建议生成通知（管理员 + 评审员）
  const pendingList = innovations.filter(i => i.status === 'pending');
  for (const p of pendingList) {
    const innov = queryOne('SELECT id FROM innovations WHERE title = ?', [p.title]);
    if (!innov) continue;
    for (const recipient of ['admin', 'reviewer']) {
      const rid = uid(recipient);
      if (rid) {
        run('INSERT INTO notifications (user_id, type, title, content, related_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
          [rid, 'pending', '新的待审核建议', `「${p.title}」已提交，等待审核。`, innov.id, daysAgo(p.days, 11)]);
      }
    }
  }
  console.log(`✅ 已生成 ${pendingList.length * 2} 条审核通知`);

  console.log('');
  console.log('✅ 演示数据初始化完成');
  console.log('📋 演示账号: admin / (ADMIN_INITIAL_PASSWORD) | zhangsan / user123 | reviewer / user123');
  process.exit(0);
}

seed().catch(err => { console.error('初始化失败:', err); process.exit(1); });
