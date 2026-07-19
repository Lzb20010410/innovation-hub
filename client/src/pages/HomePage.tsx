import { Row, Col, Card, Spin, Button, Input, message } from 'antd';
import {
  FireOutlined,
  EyeOutlined,
  LikeOutlined,
  MessageOutlined,
  UserOutlined,
  ArrowRightOutlined,
  RobotOutlined,
  SendOutlined,
  LoadingOutlined,
  BulbOutlined,
  RiseOutlined,
  AppstoreOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import { innovationAPI, aiAPI } from '../services/api';
import type { User } from '../App';

interface Props {
  user: User | null;
}

const categoryColors: Record<string, string> = {
  '流程优化': '#3b82f6',
  '技术创新': '#8b5cf6',
  '产品创意': '#ec4899',
  '管理改善': '#f59e0b',
  '降本增效': '#10b981',
  '安全环保': '#06b6d4',
  '数字化转型': '#4f46e5',
  '其他': '#64748b',
};

const categoryBgs: Record<string, string> = {
  '流程优化': '#eff6ff',
  '技术创新': '#f5f3ff',
  '产品创意': '#fdf2f8',
  '管理改善': '#fffbeb',
  '降本增效': '#ecfdf5',
  '安全环保': '#ecfeff',
  '数字化转型': '#eef2ff',
  '其他': '#f8fafc',
};

export default function HomePage({ user }: Props) {
  const navigate = useNavigate();
  const [hotList, setHotList] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [askQuestion, setAskQuestion] = useState('');
  const [askedQ, setAskedQ] = useState('');
  const [askAnswer, setAskAnswer] = useState('');
  const [askLoading, setAskLoading] = useState(false);

  const handleAsk = async () => {
    const q = askQuestion.trim();
    if (!q) return;
    if (!user) { message.warning('请先登录后再向 AI 提问'); return; }
    setAskLoading(true);
    try {
      const res = await aiAPI.ask(q);
      setAskedQ(q);
      setAskAnswer(res.data.answer);
      setAskQuestion('');
    } catch (err: any) {
      message.error(err.response?.data?.error || '提问失败，请稍后再试');
    } finally {
      setAskLoading(false);
    }
  };

  useEffect(() => {
    Promise.all([
      innovationAPI.getHot(),
      innovationAPI.getStats(),
    ]).then(([hotRes, statsRes]) => {
      setHotList(hotRes.data);
      setStats(statsRes.data);
    }).catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div style={{ display: 'flex', justifyContent: 'center', padding: 120 }}><Spin size="large" /></div>;
  }

  return (
    <div className="page-container">
      {/* Hero */}
      <div className="hero-section">
        <div className="hero-tag">
          <RobotOutlined /> AI 智能推荐
        </div>
        <h2>汇聚每一个创新火花</h2>
        <p>让好想法被看见、被讨论、被实现</p>
        <div className="hero-buttons">
          <Button type="primary" className="hero-btn-primary" onClick={() => navigate('/submit')}>
            立即投稿
          </Button>
          <Button className="hero-btn-ghost" onClick={() => navigate('/explore')}>
            浏览探索
          </Button>
        </div>

        {/* 统计 */}
        <div className="stats-grid">
          {[
            { num: stats?.totalInnovations || 0, label: '创新建议', icon: <BulbOutlined /> },
            { num: stats?.monthlyStats?.[0]?.count || 0, label: '本月新增', icon: <RiseOutlined /> },
            { num: stats?.categoryStats?.length || 0, label: '覆盖分类', icon: <AppstoreOutlined /> },
            { num: stats?.totalLikes || 0, label: '获赞总数', icon: <LikeOutlined /> },
            { num: stats?.totalComments || 0, label: '讨论总数', icon: <MessageOutlined /> },
            { num: stats?.totalUsers || 0, label: '活跃用户', icon: <TeamOutlined /> },
          ].map((s, i) => (
            <div className="stat-card" key={i}>
              <div className="stat-icon">{s.icon}</div>
              <div className="stat-number">{s.num.toLocaleString()}</div>
              <div className="stat-label">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 主内容区：左 热门推荐 + 右 AI 和分类 */}
      <Row gutter={24}>
        <Col xs={24} lg={16}>
          {/* 热门推荐 */}
          <div className="section-header">
            <div className="section-title">
              <FireOutlined style={{ color: '#ef4444' }} /> 热门推荐
            </div>
            <Button type="link" onClick={() => navigate('/explore')} style={{ fontWeight: 500, fontSize: 13 }}>
              查看全部 <ArrowRightOutlined />
            </Button>
          </div>

          {hotList.slice(0, 4).map((item, index) => (
            <Card
              key={item.id}
              className="innovation-card fade-in-up"
              style={{ animationDelay: `${index * 0.08}s`, marginBottom: 12, cursor: 'pointer' }}
              onClick={() => navigate(`/detail/${item.id}`)}
            >
              <div className="card-top-row">
                <span className="card-category" style={{ background: categoryBgs[item.category], color: categoryColors[item.category] }}>
                  {item.category}
                </span>
                <span className="card-badge">
                  {index === 0 && <span className="card-badge-hot"><FireOutlined /> 热门</span>}
                  {index > 0 && item.created_at && (() => {
                    const days = Math.floor((Date.now() - new Date(item.created_at).getTime()) / 86400000);
                    return days <= 0 ? '今天' : `${days}天前`;
                  })()}
                </span>
              </div>
              <div className="card-title">{item.title}</div>
              <div className="card-summary">{item.summary}</div>
              <div className="card-footer">
                <span className="card-author">
                  <span className="card-author-avatar">
                    {item.author_name?.charAt(0) || <UserOutlined />}
                  </span>
                  {item.author_name}
                  {item.author_department && <span style={{ color: 'var(--text-tertiary)' }}> · {item.author_department}</span>}
                </span>
                <div className="card-stats">
                  <span><LikeOutlined /> {item.likes_count}</span>
                  <span><MessageOutlined /> {item.comments_count}</span>
                  <span><EyeOutlined /> {item.views_count >= 1000 ? `${(item.views_count / 1000).toFixed(1)}k` : item.views_count}</span>
                </div>
              </div>
            </Card>
          ))}
        </Col>

        <Col xs={24} lg={8}>
          {/* AI 智能建议 */}
          <div style={{ marginTop: 50 }}>
            <div className="ai-card">
              <div className="ai-card-header">
                <RobotOutlined /> AI 智能建议
              </div>
              <div className="ai-card-content">
                {askAnswer ? (
                  <div>
                    <div style={{ fontSize: 12, color: '#7c3aed', fontWeight: 600, marginBottom: 8 }}>
                      你问：{askedQ}
                    </div>
                    <div className="ai-answer" style={{ maxHeight: 280, overflow: 'auto' }}>
                      <ReactMarkdown>{askAnswer}</ReactMarkdown>
                    </div>
                  </div>
                ) : (
                  <>
                    <p style={{ marginBottom: 10 }}>
                      根据当前热门趋势，建议重点关注「数字化转型」和「降本增效」两大方向，这两类方案近期获批率较高。
                    </p>
                    <p>也可以在下方直接问我，比如"车间质检效率低，有什么创新思路？"</p>
                  </>
                )}
              </div>
              <Input
                className="ai-card-input"
                placeholder="问问 AI，有什么创新思路..."
                value={askQuestion}
                onChange={e => setAskQuestion(e.target.value)}
                onPressEnter={handleAsk}
                disabled={askLoading}
                suffix={
                  askLoading
                    ? <LoadingOutlined style={{ color: '#7c3aed' }} />
                    : <SendOutlined style={{ color: '#7c3aed', cursor: 'pointer' }} onClick={handleAsk} />
                }
                style={{ marginTop: 14 }}
              />
            </div>
          </div>

          {/* 分类分布 */}
          {stats?.categoryStats && stats.categoryStats.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 16, color: 'var(--text-primary)' }}>
                分类分布
              </div>
              {stats.categoryStats.map((cat: any) => {
                const pct = stats.totalInnovations > 0
                  ? Math.round((cat.count / stats.totalInnovations) * 100) : 0;
                return (
                  <div className="category-bar" key={cat.category}>
                    <div className="category-bar-label">{cat.category}</div>
                    <div className="category-bar-track">
                      <div
                        className="category-bar-fill"
                        style={{
                          width: `${Math.max(pct, 5)}%`,
                          background: categoryColors[cat.category] || '#4f46e5',
                        }}
                      />
                    </div>
                    <div className="category-bar-value">{pct}%</div>
                  </div>
                );
              })}
            </div>
          )}
        </Col>
      </Row>
    </div>
  );
}
