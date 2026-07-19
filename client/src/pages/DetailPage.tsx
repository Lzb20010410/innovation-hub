import { Row, Col, Button, Tag, Spin, Input, List, Avatar, message, Popconfirm, Divider } from 'antd';
import {
  LikeOutlined, LikeFilled, StarOutlined, StarFilled,
  EyeOutlined, MessageOutlined,
  UserOutlined, ArrowLeftOutlined, RobotOutlined,
  DeleteOutlined, SendOutlined, ShareAltOutlined,
  CheckCircleOutlined, ClockCircleOutlined, LoadingOutlined, PaperClipOutlined,
} from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import { innovationAPI, commentAPI, aiAPI } from '../services/api';
import Attachments from '../components/Attachments';
import dayjs from 'dayjs';
import type { User } from '../App';

interface Props {
  user: User | null;
}

export default function DetailPage({ user }: Props) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<any>(null);
  const [comments, setComments] = useState<any[]>([]);
  const [liked, setLiked] = useState(false);
  const [favorited, setFavorited] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [loading, setLoading] = useState(true);
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [commentLoading, setCommentLoading] = useState(false);

  useEffect(() => {
    if (!id) return;
    const nid = parseInt(id);
    setLoading(true);
    Promise.all([
      innovationAPI.getDetail(nid),
      commentAPI.getList(nid),
    ]).then(([detailRes, commentsRes]) => {
      setDetail(detailRes.data);
      setComments(commentsRes.data);
      if (detailRes.data.ai_suggestion) setAiSuggestion(detailRes.data.ai_suggestion);
    }).catch(() => message.error('加载失败'))
      .finally(() => setLoading(false));
    if (user) {
      innovationAPI.getLikeStatus(nid).then(res => setLiked(res.data.liked)).catch(() => {});
    }
  }, [id, user]);

  const handleLike = async () => {
    if (!user) { message.warning('请先登录'); return; }
    try {
      const res = await innovationAPI.like(parseInt(id!));
      setLiked(res.data.liked);
      setDetail((prev: any) => ({ ...prev, likes_count: prev.likes_count + (res.data.liked ? 1 : -1) }));
    } catch { message.error('操作失败'); }
  };

  const handleFavorite = async () => {
    if (!user) { message.warning('请先登录'); return; }
    try {
      const res = await innovationAPI.favorite(parseInt(id!));
      setFavorited(res.data.favorited);
      message.success(res.data.favorited ? '已收藏' : '已取消收藏');
    } catch { message.error('操作失败'); }
  };

  const handleComment = async () => {
    if (!user) { message.warning('请先登录'); return; }
    if (!commentText.trim()) return;
    setCommentLoading(true);
    try {
      const res = await commentAPI.create(parseInt(id!), { content: commentText });
      setComments(prev => [res.data, ...prev]);
      setCommentText('');
      setDetail((prev: any) => ({ ...prev, comments_count: prev.comments_count + 1 }));
      message.success('评论成功');
    } catch { message.error('评论失败'); }
    finally { setCommentLoading(false); }
  };

  const handleDeleteComment = async (commentId: number) => {
    try {
      await commentAPI.delete(commentId);
      setComments(prev => prev.filter(c => c.id !== commentId));
      setDetail((prev: any) => ({ ...prev, comments_count: prev.comments_count - 1 }));
      message.success('已删除');
    } catch { message.error('删除失败'); }
  };

  const handleAiAnalyze = async () => {
    setAiLoading(true);
    try {
      const res = await aiAPI.analyze(parseInt(id!));
      setAiSuggestion(res.data.suggestion);
    } catch { message.error('AI分析失败'); }
    finally { setAiLoading(false); }
  };

  const handleDeleteAttachment = async (att: any) => {
    try {
      await innovationAPI.deleteAttachment(parseInt(id!), att.id);
      setDetail((prev: any) => ({ ...prev, attachments: prev.attachments.filter((a: any) => a.id !== att.id) }));
      message.success('附件已删除');
    } catch { message.error('删除失败'); }
  };

  if (loading) {
    return <div style={{ display: 'flex', justifyContent: 'center', padding: 100 }}><Spin size="large" /></div>;
  }
  if (!detail) {
    return <div className="page-container"><div className="empty-state">方案不存在</div></div>;
  }

  const statusText: Record<string, string> = { approved: '已入库', pending: '待审核', rejected: '已驳回', draft: '草稿' };

  return (
    <div className="page-container">
      <div className="detail-back" onClick={() => navigate(-1)}>
        <ArrowLeftOutlined /> 返回探索
      </div>

      <Row gutter={24}>
        {/* 左侧主内容 */}
        <Col xs={24} lg={17}>
          <div className="detail-status-badge">
            <CheckCircleOutlined /> {statusText[detail.status] || detail.status}
          </div>

          <Tag style={{ background: '#eef2ff', color: '#4f46e5', border: 'none', fontWeight: 600, marginBottom: 12 }}>
            {detail.category}
          </Tag>

          <h1 className="detail-page-title">{detail.title}</h1>

          <div className="detail-meta">
            <div className="detail-meta-author">
              <div className="detail-author-avatar">
                {detail.author_name?.charAt(0) || <UserOutlined />}
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)' }}>{detail.author_name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                  {detail.author_department} · {dayjs(detail.created_at).format('YYYY-MM-DD')}
                </div>
              </div>
            </div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 16, color: 'var(--text-tertiary)', fontSize: 13 }}>
              <span><EyeOutlined /> {detail.views_count.toLocaleString()}</span>
              <span><MessageOutlined /> {detail.comments_count}</span>
            </div>
          </div>

          <div className="detail-content">
            <ReactMarkdown>{detail.content}</ReactMarkdown>
          </div>

          {/* 附件 */}
          {detail.attachments && detail.attachments.length > 0 && (
            <div className="detail-attachments">
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14, color: 'var(--text-primary)' }}>
                <PaperClipOutlined style={{ marginRight: 6 }} />附件 ({detail.attachments.length})
              </div>
              <Attachments
                attachments={detail.attachments}
                canDelete={!!(user && (user.id === detail.author_id || user.role === 'admin'))}
                onDelete={handleDeleteAttachment}
              />
            </div>
          )}

          {/* 操作栏 */}
          <div className="detail-actions-bar">
            <div
              className={`detail-action-btn ${liked ? 'detail-action-btn-active' : ''}`}
              onClick={handleLike}
            >
              {liked ? <LikeFilled /> : <LikeOutlined />} {detail.likes_count} 点赞
            </div>
            <div className="detail-action-btn" onClick={() => navigate(`/detail/${id}#comments`)}>
              <MessageOutlined /> {detail.comments_count} 评论
            </div>
            <div
              className={`detail-action-btn ${favorited ? 'detail-action-btn-active' : ''}`}
              onClick={handleFavorite}
            >
              {favorited ? <StarFilled /> : <StarOutlined />} 收藏
            </div>
            <div className="detail-action-btn" onClick={handleAiAnalyze}>
              {aiLoading ? <LoadingOutlined /> : <RobotOutlined />} AI 分析
            </div>
            <div className="detail-action-btn">
              <ShareAltOutlined /> 分享
            </div>
          </div>

          {aiSuggestion && (
            <div className="ai-suggestion-box">
              <h4><RobotOutlined /> AI 智能分析建议</h4>
              <ReactMarkdown>{aiSuggestion}</ReactMarkdown>
            </div>
          )}

          {/* 评论区 */}
          <div className="comment-section" id="comments">
            <h3>评论 ({detail.comments_count})</h3>

            {user && (
              <div className="comment-input-box">
                <Input.TextArea
                  value={commentText}
                  onChange={e => setCommentText(e.target.value)}
                  placeholder="写下你的看法..."
                  rows={3}
                  variant="borderless"
                  style={{ background: 'transparent', resize: 'none' }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    onClick={handleComment}
                    loading={commentLoading}
                    disabled={!commentText.trim()}
                    style={{ borderRadius: 8 }}
                  >
                    发表
                  </Button>
                </div>
              </div>
            )}

            {comments.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-tertiary)' }}>
                暂无评论，来发表第一条评论吧
              </div>
            ) : (
              <List
                dataSource={comments}
                renderItem={(item: any) => (
                  <div className="comment-item">
                    <div style={{ display: 'flex', gap: 12 }}>
                      <Avatar style={{ background: 'var(--primary-bg)', color: 'var(--primary)', fontWeight: 600, flexShrink: 0 }}>
                        {item.user_name?.charAt(0)}
                      </Avatar>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <span style={{ fontWeight: 600, fontSize: 14 }}>{item.user_name}</span>
                            {item.user_department && <span style={{ color: 'var(--text-tertiary)', fontSize: 12, marginLeft: 6 }}>· {item.user_department}</span>}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ color: 'var(--text-tertiary)', fontSize: 12 }}>
                              {dayjs(item.created_at).format('YYYY-MM-DD HH:mm')}
                            </span>
                            {user && (user.id === item.user_id || user.role === 'admin') && (
                              <Popconfirm title="确定删除？" onConfirm={() => handleDeleteComment(item.id)}>
                                <Button type="text" size="small" icon={<DeleteOutlined />} danger />
                              </Popconfirm>
                            )}
                          </div>
                        </div>
                        <p style={{ margin: '8px 0 0', color: 'var(--text-primary)', lineHeight: 1.7, fontSize: 14 }}>
                          {item.content}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              />
            )}
          </div>
        </Col>

        {/* 右侧审核进度 */}
        <Col xs={24} lg={7}>
          <div className="review-timeline" style={{ marginTop: 32 }}>
            <h4>审核进度</h4>
            <div className="timeline-item">
              <div className="timeline-dot timeline-dot-done"><CheckCircleOutlined /></div>
              <div className="timeline-content">
                <h5>已提交</h5>
                <p>{dayjs(detail.created_at).format('YYYY-MM-DD HH:mm')}</p>
              </div>
            </div>
            <div className="timeline-item">
              <div className={`timeline-dot ${detail.status === 'pending' ? 'timeline-dot-active' : detail.status === 'approved' ? 'timeline-dot-done' : 'timeline-dot-pending'}`}>
                {detail.status === 'pending' ? <ClockCircleOutlined /> : <CheckCircleOutlined />}
              </div>
              <div className="timeline-content">
                <h5>审核中</h5>
                <p>创新委员会{detail.status === 'pending' ? ' · 审核中' : ''}</p>
              </div>
            </div>
            <div className="timeline-item">
              <div className={`timeline-dot ${detail.status === 'approved' ? 'timeline-dot-done' : 'timeline-dot-pending'}`}>
                <CheckCircleOutlined />
              </div>
              <div className="timeline-content">
                <h5>正式入库</h5>
                <p>{detail.status === 'approved' && detail.reviewed_at ? dayjs(detail.reviewed_at).format('YYYY-MM-DD') : detail.status === 'approved' ? '已入库' : '等待审核通过后进入'}</p>
              </div>
            </div>
          </div>

          {detail.tags && (
            <div style={{ marginTop: 16, background: '#fff', borderRadius: 'var(--radius-lg)', padding: 20, border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>标签</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {detail.tags.split(',').map((tag: string) => (
                  <Tag key={tag} style={{ borderRadius: 12, padding: '2px 10px', margin: 0 }}>{tag.trim()}</Tag>
                ))}
              </div>
            </div>
          )}
        </Col>
      </Row>
    </div>
  );
}
