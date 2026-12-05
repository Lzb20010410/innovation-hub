import { Alert, Button, Collapse, Empty, Input, Spin, message } from 'antd';
import { ArrowRightOutlined, RobotOutlined, SendOutlined } from '@ant-design/icons';
import { isAxiosError } from 'axios';
import { Link } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import { innovationAPI, aiAPI } from '../services/api';
import { requestAIConsent } from '../services/aiConsent';
import ProjectCard from '../components/ProjectCard';
import type { CollectionProject } from '../components/ProjectCard';
import type { User } from '../App';
import '../styles/collection.css';

interface Props {
  user: User | null;
  refreshKey?: number;
}

interface CollectionStats {
  totalInnovations: number;
  totalUsers: number;
  totalLikes: number;
  totalComments: number;
}

export default function HomePage({ user, refreshKey = 0 }: Props) {
  const [hotList, setHotList] = useState<CollectionProject[]>([]);
  const [hotLoading, setHotLoading] = useState(true);
  const [hotError, setHotError] = useState(false);
  const [hotAttempt, setHotAttempt] = useState(0);
  const [stats, setStats] = useState<CollectionStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(false);
  const [statsAttempt, setStatsAttempt] = useState(0);
  const [askQuestion, setAskQuestion] = useState('');
  const [askedQ, setAskedQ] = useState('');
  const [askAnswer, setAskAnswer] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState('');
  const [askDemo, setAskDemo] = useState(false);
  const mounted = useRef(false);
  const askPending = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => { setHotLoading(true); }, [hotAttempt]);

  useEffect(() => {
    let active = true;
    setHotError(false);
    innovationAPI.getHot()
      .then(res => {
        if (!Array.isArray(res.data)) throw new Error('Invalid project list');
        if (active) setHotList(res.data);
      })
      .catch(() => { if (active) setHotError(true); })
      .finally(() => { if (active) setHotLoading(false); });
    return () => { active = false; };
  }, [hotAttempt, refreshKey]);

  useEffect(() => { setStatsLoading(true); }, [statsAttempt]);

  useEffect(() => {
    let active = true;
    setStatsError(false);
    innovationAPI.getStats()
      .then(res => {
        const data = res.data as CollectionStats;
        if (![data.totalInnovations, data.totalUsers, data.totalLikes, data.totalComments].every(Number.isFinite)) {
          throw new Error('Invalid collection statistics');
        }
        if (active) setStats(data);
      })
      .catch(() => { if (active) setStatsError(true); })
      .finally(() => { if (active) setStatsLoading(false); });
    return () => { active = false; };
  }, [statsAttempt, refreshKey]);

  const handleAsk = async () => {
    const question = askQuestion.trim();
    if (!question || askPending.current) return;
    if (!user) {
      message.warning('请先登录后再向 AI 提问');
      return;
    }
    askPending.current = true;
    setAskLoading(true);
    setAskError('');
    try {
      const consent = await requestAIConsent('本次输入的问题');
      if (consent === undefined || !mounted.current) return;
      const res = await aiAPI.ask(question, consent);
      if (typeof res.data.answer !== 'string' || !res.data.answer.trim()) throw new Error('Empty answer');
      if (!mounted.current) return;
      setAskedQ(question);
      setAskAnswer(res.data.answer);
      setAskDemo(res.data.demo === true);
      setAskQuestion('');
    } catch (error: unknown) {
      if (mounted.current) {
        const detail = isAxiosError(error) ? error.response?.data?.error : undefined;
        setAskError(typeof detail === 'string' ? detail : error instanceof Error ? error.message : '暂时无法回答，请稍后重新发送。');
      }
    } finally {
      askPending.current = false;
      if (mounted.current) setAskLoading(false);
    }
  };

  const featured = hotList[0];
  const projects = hotList.slice(1, 7);
  const statistics = stats ? [
    { label: '已收录项目', value: stats.totalInnovations },
    { label: '已注册成员', value: stats.totalUsers },
    { label: '累计获赞', value: stats.totalLikes },
    { label: '累计讨论', value: stats.totalComments },
  ] : [];

  return (
    <div className="collection-page">
      <header className="collection-heading">
        <div>
          <span className="collection-eyebrow">INNOVATION COLLECTION</span>
          <h1>创新成果库</h1>
          <p>记录每一份实践，发现值得交流与复用的经验。</p>
        </div>
        <Link className="collection-text-link" to="/explore">浏览全部项目 <ArrowRightOutlined aria-hidden="true" /></Link>
      </header>

      <section className="collection-featured" aria-label="热门项目" aria-busy={hotLoading}>
        {hotLoading ? (
          <div className="collection-boundary collection-boundary--featured" role="status">
            <Spin size="large" /><p>正在加载热门项目…</p>
          </div>
        ) : hotError ? (
          <div className="collection-boundary">
            <Alert
              type="error"
              showIcon
              message="热门项目加载失败"
              description="请检查网络后重试，或前往全部项目继续浏览。"
              action={<Button onClick={() => setHotAttempt(value => value + 1)}>重试</Button>}
            />
          </div>
        ) : featured ? (
          <ProjectCard project={featured} variant="featured" />
        ) : (
          <div className="collection-boundary">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无已公开的项目">
              <Link className="collection-text-link" to="/submit">提交一份创新建议 <ArrowRightOutlined aria-hidden="true" /></Link>
            </Empty>
          </div>
        )}
      </section>

      <section className="collection-stats" aria-label="成果库统计" aria-busy={statsLoading}>
        {statsLoading ? (
          <div className="collection-inline-state" role="status"><Spin size="small" />正在加载统计…</div>
        ) : statsError ? (
          <div className="collection-inline-state" role="status">
            <span>统计暂不可用</span><Button type="link" onClick={() => setStatsAttempt(value => value + 1)}>重试</Button>
          </div>
        ) : (
          <dl className="collection-stats-list">
            {statistics.map(stat => (
              <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value.toLocaleString('zh-CN')}</dd></div>
            ))}
          </dl>
        )}
      </section>

      {!hotLoading && !hotError && projects.length > 0 && (
        <section className="collection-section" aria-labelledby="home-projects-title">
          <div className="collection-section-heading">
            <div>
              <h2 id="home-projects-title">项目一览</h2>
              <p>继续浏览热门项目，了解不同方向的创新实践。</p>
            </div>
            <Link className="collection-text-link" to="/explore">查看全部 <ArrowRightOutlined aria-hidden="true" /></Link>
          </div>
          <div className="collection-grid">
            {projects.map(project => <ProjectCard key={project.id} project={project} />)}
          </div>
        </section>
      )}

      <section className="collection-section" aria-label="AI 问答">
        <Collapse
          className="collection-assistant"
          expandIconPosition="end"
          items={[{
            key: 'ask',
            label: <span className="collection-assistant-heading"><RobotOutlined aria-hidden="true" /><span>问问 AI</span><span className="collection-assistant-hint">按需获取创新思路</span></span>,
            children: (
              <div className="collection-assistant-content">
                <p className="collection-help">描述你希望改善的问题，主动发送后获取回答。请勿输入公司机密或个人敏感信息；回答仅供参考。</p>
                {!user && <p className="collection-help">使用前请先 <Link to="/login">登录</Link>。</p>}
                <form className="collection-ask-form" onSubmit={event => { event.preventDefault(); void handleAsk(); }}>
                  <label htmlFor="collection-question">你的问题</label>
                  <Input.TextArea
                    id="collection-question"
                    value={askQuestion}
                    onChange={event => setAskQuestion(event.target.value)}
                    placeholder="例如：如何减少流程中的重复录入？"
                    autoSize={{ minRows: 2, maxRows: 6 }}
                    disabled={askLoading}
                    maxLength={4000}
                  />
                  <div className="collection-ask-actions">
                    <span role="status">{askLoading ? '正在生成回答，请稍候…' : askAnswer ? '回答已生成，可在下方阅读。' : '仅在点击发送后发起问答'}</span>
                    <Button type="primary" htmlType="submit" icon={<SendOutlined />} loading={askLoading} disabled={!askQuestion.trim()}>发送问题</Button>
                  </div>
                </form>
                {askError && <Alert type="error" showIcon message={askError} />}
                {askAnswer && (
                  <div className="collection-answer" role="region" aria-label="AI 回答" tabIndex={0}>
                    <p className="collection-answer-question">你问：{askedQ}</p>
                    {askDemo && <Alert type="info" showIcon message="演示回答：当前返回的是示例内容，并非实时模型生成。" />}
                    <div className="collection-answer-markdown">
                      <ReactMarkdown skipHtml components={{ img: () => null }}>{askAnswer}</ReactMarkdown>
                    </div>
                  </div>
                )}
              </div>
            ),
          }]}
        />
      </section>
    </div>
  );
}
