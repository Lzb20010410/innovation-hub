import { Alert, Avatar, Button, ConfigProvider, Image, Input, Modal, Popconfirm, Spin, Tag } from 'antd';
import {
  ArrowLeftOutlined, CheckCircleOutlined, ClockCircleOutlined, CloseOutlined,
  DeleteOutlined, DownloadOutlined, ExpandOutlined, EyeOutlined, FileOutlined,
  LikeFilled, LikeOutlined, MessageOutlined, PaperClipOutlined, RobotOutlined,
  SendOutlined, ShareAltOutlined, ShrinkOutlined, StarFilled, StarOutlined,
} from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import dayjs from 'dayjs';
import { isAxiosError } from 'axios';
import { innovationAPI, commentAPI, aiAPI } from '../services/api';
import { requestAIConsent } from '../services/aiConsent';
import { attUrl, formatSize, isImageAtt, isPdfAtt } from '../components/Attachments';
import type { AttachmentMeta } from '../components/Attachments';
import type { User } from '../App';
import '../styles/project-reader.css';

interface Props {
  user: User | null;
  modal?: boolean;
  onClose?: () => void;
  onProjectChange?: () => void;
}

interface Project {
  id: number;
  title: string;
  summary?: string;
  content?: string;
  category?: string;
  tags?: string;
  author_id: number;
  author_name?: string;
  author_department?: string;
  status: string;
  created_at?: string;
  reviewed_at?: string;
  reject_reason?: string;
  views_count: number;
  likes_count: number;
  comments_count: number;
  ai_suggestion?: string;
  attachments?: AttachmentMeta[];
  revision: number;
  source_type?: 'daily' | 'competition';
  competition_year?: number;
  competition_name?: string;
  award?: string;
  team_members?: string;
  project_department?: string;
  implementation_status?: 'idea' | 'pilot' | 'implemented';
  outcomes?: string;
  history?: { id: number; action: string; to_status: string; actor_name: string; reason?: string; created_at: string }[];
}

interface Comment {
  id: number;
  user_id: number;
  user_name?: string;
  user_department?: string;
  created_at?: string;
  content: string;
}

type Chapter = 'overview' | 'content' | 'materials' | 'ai' | 'comments' | 'review';
type LoadError = { notFound: boolean; message: string };
const statusText: Record<string, string> = {
  approved: '已入库', pending: '待审核', rejected: '已驳回', draft: '草稿',
};

function dateText(value?: string, time = false) {
  return value && dayjs(value).isValid() ? dayjs(value).format(time ? 'YYYY-MM-DD HH:mm' : 'YYYY-MM-DD') : '未记录';
}

function errorText(error: unknown, fallback: string) {
  if (isAxiosError(error)) {
    if (!error.response) return `${fallback}：网络连接失败或请求超时，请重试。`;
    const reason = error.response.data?.error;
    if (typeof reason === 'string') return `${fallback}：${reason}`;
  } else if (error instanceof Error && error.message) {
    return `${fallback}：${error.message}`;
  }
  return fallback;
}

export default function DetailPage(props: Props) {
  const { id = '' } = useParams();
  useLayoutEffect(() => {
    if (!props.modal) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Route overlays unmount immediately, before Ant's normal close animation can restore focus.
    return () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [props.modal]);
  // A new project/account gets fresh state; no previous report or toggle state leaks into it.
  return <ProjectReader key={`${id}:${props.user?.id ?? 'guest'}`} {...props} id={id} />;
}

function ProjectReader({ id, user, modal = false, onClose, onProjectChange }: Props & { id: string }) {
  const navigate = useNavigate();
  const uid = useId();
  const projectId = /^\d+$/.test(id) ? Number(id) : NaN;
  const validId = Number.isSafeInteger(projectId) && projectId > 0;
  const [detail, setDetail] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState('');
  const [commentsAttempt, setCommentsAttempt] = useState(0);
  const [liked, setLiked] = useState<boolean | null>(null);
  const [likeLoading, setLikeLoading] = useState(!!user);
  const [likeError, setLikeError] = useState('');
  const [likeAttempt, setLikeAttempt] = useState(0);
  const [favorited, setFavorited] = useState<boolean | null>(null);
  const [favoriteError, setFavoriteError] = useState('');
  const [favoriteAttempt, setFavoriteAttempt] = useState(0);
  const [commentText, setCommentText] = useState('');
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>());
  const alive = useRef(true);
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const shareInput = useRef<HTMLInputElement>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const [activeChapter, setActiveChapter] = useState<Chapter>('overview');
  const scroller = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Partial<Record<Chapter, HTMLElement>>>({});
  const [preview, setPreview] = useState({ visible: false, current: 0 });
  const [opened, setOpened] = useState(!modal);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setDetail(null);
    setAiSuggestion('');
    if (!validId) {
      setLoadError({ notFound: true, message: '项目地址无效，请返回项目库重新选择。' });
      setLoading(false);
      return;
    }
    innovationAPI.getDetail(projectId).then(res => {
      if (cancelled) return;
      setDetail(res.data);
      setAiSuggestion(res.data.ai_suggestion || '');
    }).catch(error => {
      if (cancelled) return;
      const notFound = isAxiosError(error) && error.response?.status === 404;
      setLoadError({ notFound, message: notFound ? '项目不存在或已被移除。' : errorText(error, '项目加载失败') });
    }).finally(() => { if (!cancelled) setLoading(false); });
    // API helpers do not accept AbortSignal; ignore every stale response on cleanup.
    return () => { cancelled = true; };
  }, [projectId, validId, detailAttempt]);

  useEffect(() => {
    let cancelled = false;
    if (!validId) return;
    setCommentsLoading(true);
    setCommentsError('');
    commentAPI.getList(projectId).then(res => {
      if (!cancelled) setComments(res.data);
    }).catch(error => {
      if (!cancelled) setCommentsError(errorText(error, '讨论加载失败'));
    }).finally(() => { if (!cancelled) setCommentsLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, validId, commentsAttempt]);

  useEffect(() => {
    let cancelled = false;
    if (!user || !validId) { setLikeLoading(false); return; }
    setLikeLoading(true);
    setLikeError('');
    innovationAPI.getLikeStatus(projectId).then(res => {
      if (!cancelled) setLiked(res.data.liked);
    }).catch(error => {
      if (!cancelled) setLikeError(errorText(error, '点赞状态加载失败'));
    }).finally(() => { if (!cancelled) setLikeLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, validId, user?.id, likeAttempt]);

  useEffect(() => {
    let cancelled = false;
    if (!user || !validId) return;
    setFavoriteError('');
    innovationAPI.getFavoriteStatus(projectId).then(res => {
      if (!cancelled) setFavorited(res.data.favorited);
    }).catch(error => {
      if (!cancelled) setFavoriteError(errorText(error, '收藏状态加载失败'));
    });
    return () => { cancelled = true; };
  }, [projectId, validId, user?.id, favoriteAttempt]);

  useEffect(() => {
    if (shareUrl) {
      shareInput.current?.focus({ preventScroll: true });
      shareInput.current?.select();
    }
  }, [shareUrl]);

  const attachments = detail?.attachments || [];
  const images = attachments.filter(isImageAtt);
  const chapters: { key: Chapter; label: string }[] = [
    { key: 'overview', label: '概览' },
    ...(detail?.content ? [{ key: 'content' as const, label: '项目正文' }] : []),
    ...(attachments.length ? [{ key: 'materials' as const, label: '成果资料' }] : []),
    { key: 'ai', label: 'AI 分析' },
    { key: 'comments', label: '交流讨论' },
    ...(detail?.status ? [{ key: 'review' as const, label: '审核记录' }] : []),
  ];
  const chapterKeys = chapters.map(chapter => chapter.key).join(',');

  useEffect(() => {
    const container = scroller.current;
    if (!container || !detail || !opened) return;
    let frame = 0;
    const updateChapter = () => {
      frame = 0;
      const keys = chapterKeys.split(',') as Chapter[];
      let current = keys[0];
      const boundary = container.getBoundingClientRect().top + 72;
      for (const key of keys) {
        const section = sectionRefs.current[key];
        if (section && section.getBoundingClientRect().top <= boundary) current = key;
      }
      if (container.scrollTop > 0 && container.scrollTop + container.clientHeight >= container.scrollHeight - 3) {
        current = keys[keys.length - 1];
      }
      setActiveChapter(current);
    };
    const queueUpdate = () => { if (!frame) frame = requestAnimationFrame(updateChapter); };
    container.addEventListener('scroll', queueUpdate, { passive: true });
    const resize = new ResizeObserver(queueUpdate);
    resize.observe(container);
    if (container.firstElementChild) resize.observe(container.firstElementChild);
    updateChapter();
    return () => {
      container.removeEventListener('scroll', queueUpdate);
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [detail, opened, chapterKeys]);

  const goToChapter = (key: Chapter) => {
    const container = scroller.current;
    const section = sectionRefs.current[key];
    if (!container || !section) return;
    const top = section.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 28;
    section.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true });
    container.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setActiveChapter(key);
  };

  const requireLogin = () => {
    if (user) return true;
    setActionError('请先登录后再进行此操作。');
    return false;
  };

  // Synchronous ref guard also rejects rapid clicks before React has rendered disabled controls.
  const mutate = async (key: string, failure: string, work: () => Promise<(() => void)>) => {
    if (!requireLogin() || pendingRef.current.has(key)) return;
    pendingRef.current.add(key);
    setPending(new Set(pendingRef.current));
    setActionError('');
    setFeedback('');
    try {
      const apply = await work();
      if (alive.current) apply();
      if (key === 'like' || key === 'comment' || key.startsWith('comment-') || key.startsWith('attachment-')) onProjectChange?.();
    } catch (error) {
      if (alive.current) setActionError(errorText(error, failure));
    } finally {
      pendingRef.current.delete(key);
      if (alive.current) setPending(new Set(pendingRef.current));
    }
  };

  const handleLike = () => mutate('like', '点赞操作失败', async () => {
    const res = await innovationAPI.like(projectId);
    return () => {
      setLiked(res.data.liked);
      setDetail(prev => prev && ({ ...prev, likes_count: Math.max(0, Number(prev.likes_count || 0) + (res.data.liked ? 1 : -1)) }));
      setFeedback(res.data.liked ? '已点赞' : '已取消点赞');
    };
  });

  const handleFavorite = () => mutate('favorite', '收藏操作失败', async () => {
    const res = await innovationAPI.favorite(projectId);
    return () => {
      setFavorited(res.data.favorited);
      setFeedback(res.data.favorited ? '已收藏' : '已取消收藏');
    };
  });

  const handleComment = () => {
    const content = commentText.trim();
    if (!content) return;
    return mutate('comment', '评论发表失败', async () => {
      const res = await commentAPI.create(projectId, { content });
      return () => {
        setComments(prev => [res.data, ...prev]);
        setCommentText('');
        setDetail(prev => prev && ({ ...prev, comments_count: Number(prev.comments_count || 0) + 1 }));
        setFeedback('评论已发表');
      };
    });
  };

  const handleDeleteComment = (commentId: number) => mutate(`comment-${commentId}`, '评论删除失败', async () => {
    await commentAPI.delete(commentId);
    return () => {
      setComments(prev => prev.filter(comment => comment.id !== commentId));
      setDetail(prev => prev && ({ ...prev, comments_count: Math.max(0, Number(prev.comments_count || 0) - 1) }));
      setFeedback('评论已删除');
    };
  });

  const handleDeleteAttachment = (attachment: AttachmentMeta) => {
    if (attachment.id === undefined || !detail) return;
    return mutate(`attachment-${attachment.id}`, '附件删除失败', async () => {
      const res = await innovationAPI.deleteAttachment(projectId, attachment.id!, detail.revision);
      return () => {
        setDetail(prev => prev && ({ ...prev, status: res.data.status, revision: res.data.revision, attachments: prev.attachments?.filter(item => item.id !== attachment.id) }));
        setAiSuggestion('');
        setDetailAttempt(value => value + 1);
        setFeedback(res.data.message);
      };
    });
  };

  const handleAiAnalyze = () => mutate('ai', 'AI 分析失败', async () => {
    const consent = await requestAIConsent('此项目的标题、摘要、分类和正文（不含附件与讨论）');
    if (consent === undefined || !alive.current) return () => {};
    const res = await aiAPI.analyze(projectId, consent);
    return () => { setAiSuggestion(res.data.suggestion); setFeedback(res.data.demo ? '已生成本地模板建议，非实时模型分析' : 'AI 分析已更新'); };
  });

  const handleShare = async () => {
    if (pendingRef.current.has('share')) return;
    pendingRef.current.add('share');
    setPending(new Set(pendingRef.current));
    const url = new URL(`/detail/${encodeURIComponent(id)}`, window.location.origin).href;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      if (alive.current) { setShareUrl(''); setFeedback('项目直达链接已复制'); }
    } catch {
      if (alive.current) { setShareUrl(url); setFeedback('无法自动复制，请复制下方项目链接。'); }
    } finally {
      pendingRef.current.delete('share');
      if (alive.current) setPending(new Set(pendingRef.current));
    }
  };

  const close = () => { if (onClose) onClose(); else navigate('/explore'); };
  const sectionId = (key: Chapter) => `${uid}-${key}`;
  const sectionProps = (key: Chapter) => ({
    id: sectionId(key),
    ref: (element: HTMLElement | null) => { if (element) sectionRefs.current[key] = element; else delete sectionRefs.current[key]; },
    'aria-labelledby': `${sectionId(key)}-heading`,
  });
  const heading = (key: Chapter, title: string) => (
    <h2 id={`${sectionId(key)}-heading`} className="pr-section-title" tabIndex={-1}>{title}</h2>
  );
  const canDeleteAttachments = !!user && (user.id === detail?.author_id || user.role === 'admin');
  const canAnalyze = !!user && (user.id === detail?.author_id || ['admin', 'reviewer'].includes(user.role));

  const reader = (
    <div className={`project-reader${modal ? '' : ' project-reader-page'}`} lang="zh-CN">
      <header className="pr-toolbar">
        <div className="pr-toolbar-main">
          <div className="pr-toolbar-copy">
            <span className="pr-toolbar-eyebrow">创新成果库 / 项目阅读</span>
            <span className="pr-toolbar-title">{detail?.title || '项目详情'}</span>
          </div>
          <div className="pr-toolbar-actions">
            <Button ref={shareButton} icon={<ShareAltOutlined />} onClick={handleShare} disabled={!detail} loading={pending.has('share')} aria-label="复制项目直达链接">分享</Button>
            {modal ? <>
              <Button className="pr-expand" icon={expanded ? <ShrinkOutlined /> : <ExpandOutlined />} onClick={() => setExpanded(value => !value)} aria-pressed={expanded} aria-label={expanded ? '还原阅读窗口大小' : '展开阅读窗口至接近全屏'}>{expanded ? '还原' : '展开'}</Button>
              <Button ref={closeButton} icon={<CloseOutlined />} onClick={close} aria-label="关闭项目阅读窗口">关闭</Button>
            </> : <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/explore')}>返回项目库</Button>}
          </div>
        </div>
        <div className="pr-feedback" role="status" aria-live="polite">{feedback}</div>
        {actionError && <Alert className="pr-action-error" type="error" showIcon message={actionError} closable onClose={() => setActionError('')} />}
        {shareUrl && <div className="pr-share-fallback">
          <label htmlFor={`${uid}-share`}>项目直达链接</label>
          <input id={`${uid}-share`} ref={shareInput} readOnly value={shareUrl} onFocus={event => event.target.select()} />
          <Button onClick={() => { shareButton.current?.focus({ preventScroll: true }); setShareUrl(''); }} aria-label="收起手动复制链接">收起</Button>
        </div>}
      </header>
      <div className="pr-body">
        <aside className="pr-rail">
          <span className="pr-rail-label">阅读目录</span>
          <nav className="pr-chapters" aria-label="项目章节">
            {chapters.map((chapter, index) => <button key={chapter.key} type="button" className="pr-chapter" disabled={!detail} onClick={() => goToChapter(chapter.key)} aria-controls={detail ? sectionId(chapter.key) : undefined} aria-current={activeChapter === chapter.key ? 'location' : undefined}>
              <span className="pr-chapter-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>{chapter.label}
            </button>)}
          </nav>
          <p className="pr-rail-note">专注内容<br />让经验被看见</p>
        </aside>
        <div ref={scroller} className="pr-scroll" role="region" aria-label="项目阅读内容，可滚动" tabIndex={0} aria-busy={loading}>
          {loading ? <div className="pr-load-state" role="status"><Spin size="large" /><p>正在加载项目…</p></div> : loadError || !detail ? <div className="pr-load-state" role="alert">
            <h1>{loadError?.notFound ? '未找到项目' : '暂时无法加载项目'}</h1>
            <p>{loadError?.message || '请稍后重试。'}</p>
            <div className="pr-inline-actions"><Button type="primary" onClick={() => setDetailAttempt(value => value + 1)}>重新加载</Button><Button onClick={modal ? close : () => navigate('/explore')}>{modal ? '关闭阅读' : '返回项目库'}</Button></div>
          </div> : <article className="pr-article">
            <header className="pr-intro" {...sectionProps('overview')}>
              <div className="pr-kicker">
                {detail.category && <span>{detail.category}</span>}
                <Tag className={`pr-status pr-status-${detail.status}`} icon={detail.status === 'approved' ? <CheckCircleOutlined /> : detail.status === 'pending' ? <ClockCircleOutlined /> : undefined}>{statusText[detail.status] || detail.status}</Tag>
              </div>
              <h1 className="pr-title" id={`${sectionId('overview')}-heading`} tabIndex={-1}>{detail.title}</h1>
              {detail.summary && <p className="pr-summary">{detail.summary}</p>}
              <dl className="pr-metadata">
                <div><dt>投稿人</dt><dd>{detail.author_name || '未记录'}</dd></div>
                <div><dt>项目部门</dt><dd>{detail.project_department || detail.author_department || '未填写'}</dd></div>
                <div><dt>创建日期</dt><dd>{dateText(detail.created_at)}</dd></div>
                <div><dt>成果来源</dt><dd>{detail.source_type === 'competition' ? '创新大赛' : detail.source_type === 'daily' ? '日常创意' : '未记录'}</dd></div>
                {detail.source_type === 'competition' && <>
                  <div><dt>比赛年份</dt><dd>{detail.competition_year || '未记录'}</dd></div>
                  <div><dt>比赛名称</dt><dd>{detail.competition_name || '未记录'}</dd></div>
                  <div><dt>奖项</dt><dd>{detail.award || '未记录'}</dd></div>
                </>}
                <div><dt>团队成员</dt><dd>{detail.team_members || '未记录'}</dd></div>
                <div><dt>实施阶段</dt><dd>{detail.implementation_status ? { idea: '构想', pilot: '试点', implemented: '已落地' }[detail.implementation_status] : '未记录'}</dd></div>
              </dl>
              {detail.outcomes && <div className="pr-prose"><h2>实际成效</h2><p style={{ whiteSpace: 'pre-wrap' }}>{detail.outcomes}</p></div>}
              {canDeleteAttachments && <Button onClick={() => navigate(`/submit/${projectId}`)}>编辑项目</Button>}
              <div className="pr-overview-footer">
                <div className="pr-tags" aria-label="项目标签">{detail.tags?.split(',').map(tag => tag.trim()).filter(Boolean).map((tag, index) => <Tag key={`${tag}-${index}`}>{tag}</Tag>)}</div>
                <span className="pr-stats"><EyeOutlined /> {Number(detail.views_count || 0).toLocaleString()} 次浏览</span>
              </div>
              <div className="pr-project-actions" aria-label="项目互动">
                <Button icon={liked ? <LikeFilled /> : <LikeOutlined />} aria-pressed={liked ?? undefined} onClick={handleLike} loading={pending.has('like') || likeLoading} disabled={!!likeError} className={liked ? 'pr-selected' : ''}>{Number(detail.likes_count || 0)} 点赞</Button>
                <Button icon={favorited ? <StarFilled /> : <StarOutlined />} aria-pressed={favorited ?? undefined} aria-describedby={user && favorited === null && !favoriteError ? `${uid}-favorite-note` : undefined} className={favorited ? 'pr-selected' : ''} onClick={handleFavorite} disabled={!!user && (favorited === null || !!favoriteError)} loading={pending.has('favorite')}>{favorited ? '取消收藏' : '收藏'}</Button>
                <Button icon={<MessageOutlined />} onClick={() => goToChapter('comments')}>{Number(detail.comments_count || 0)} 条讨论</Button>
                <Button icon={<RobotOutlined />} onClick={() => goToChapter('ai')}>AI 分析</Button>
              </div>
              {user && favorited === null && !favoriteError && <p className="pr-note" id={`${uid}-favorite-note`}>正在加载收藏状态…</p>}
              {favoriteError && <Alert type="error" showIcon message={favoriteError} action={<Button size="small" onClick={() => setFavoriteAttempt(value => value + 1)}>重试</Button>} />}
              {likeError && <Alert type="error" showIcon message={likeError} action={<Button size="small" onClick={() => setLikeAttempt(value => value + 1)}>重试</Button>} />}
            </header>

            {detail.content && <section className="pr-section" {...sectionProps('content')}>
              {heading('content', '项目正文')}
              <div className="pr-prose"><ReactMarkdown skipHtml components={{ img: () => null }}>{detail.content}</ReactMarkdown></div>
            </section>}

            {attachments.length > 0 && <section className="pr-section" {...sectionProps('materials')}>
              {heading('materials', '成果资料')}
              <p className="pr-note"><PaperClipOutlined /> {attachments.length} 份附件 · 由投稿人提供</p>
              <Image.PreviewGroup items={images.map(attachment => ({ src: attUrl(attachment), alt: attachment.original_name }))} preview={{ visible: preview.visible, current: preview.current, onVisibleChange: visible => setPreview(value => ({ ...value, visible })), onChange: current => setPreview(value => ({ ...value, current })) }}>
                <ul className="pr-materials">
                  {attachments.map(attachment => <li key={attachment.id ?? attachment.stored_name} className="pr-material">
                    {isImageAtt(attachment) ? <button type="button" className="pr-thumbnail" aria-label={`预览图片：${attachment.original_name}`} onClick={() => setPreview({ visible: true, current: images.indexOf(attachment) })}><img src={attUrl(attachment)} alt="" loading="lazy" /></button> : <span className="pr-file-icon" aria-hidden="true"><FileOutlined /></span>}
                    <div className="pr-material-info"><span>{attachment.original_name}</span><small>{formatSize(attachment.size)}</small></div>
                    <div className="pr-material-actions">
                      {isPdfAtt(attachment) && <Button type="text" icon={<EyeOutlined />} href={attUrl(attachment)} target="_blank" rel="noopener noreferrer" aria-label={`在新标签页预览：${attachment.original_name}`}>预览</Button>}
                      <Button type="text" icon={<DownloadOutlined />} href={attUrl(attachment)} download={attachment.original_name} aria-label={`下载：${attachment.original_name}`}>下载</Button>
                      {canDeleteAttachments && attachment.id !== undefined && <Popconfirm title="确定删除此附件？" description={`${attachment.original_name}。已入库项目删除附件后将退出公开目录并重新审核。`} okText="删除" cancelText="取消" disabled={pending.has(`attachment-${attachment.id}`)} onConfirm={() => handleDeleteAttachment(attachment)}>
                        <Button type="text" danger icon={<DeleteOutlined />} aria-label={`删除附件：${attachment.original_name}`} loading={pending.has(`attachment-${attachment.id}`)}>删除</Button>
                      </Popconfirm>}
                    </div>
                  </li>)}
                </ul>
              </Image.PreviewGroup>
            </section>}

            <section className="pr-section" {...sectionProps('ai')}>
              {heading('ai', 'AI 分析')}
              <div className="pr-section-tools"><p className="pr-note">仅供参考，不替代专业判断。由作者、评审或管理员主动生成；外发前需确认。</p>{canAnalyze && <Button icon={<RobotOutlined />} onClick={handleAiAnalyze} loading={pending.has('ai')}>{aiSuggestion ? '重新分析' : '开始分析'}</Button>}</div>
              {pending.has('ai') && <p className="pr-note" role="status">正在分析，请稍候…</p>}
              {aiSuggestion ? <div className="pr-prose pr-ai-report"><ReactMarkdown skipHtml components={{ img: () => null }}>{aiSuggestion}</ReactMarkdown></div> : <p className="pr-empty">尚无 AI 分析报告。{!canAnalyze && '可由项目作者、评审或管理员生成。'}</p>}
            </section>

            <section className="pr-section" {...sectionProps('comments')}>
              {heading('comments', `交流讨论（${Number(detail.comments_count || 0)}）`)}
              {user ? <form className="pr-comment-form" onSubmit={event => { event.preventDefault(); void handleComment(); }}>
                <label htmlFor={`${uid}-comment`}>写下你的看法</label>
                <Input.TextArea id={`${uid}-comment`} value={commentText} onChange={event => setCommentText(event.target.value)} placeholder="分享经验，或提出一个问题…" rows={3} disabled={pending.has('comment')} />
                <div className="pr-form-actions"><Button type="primary" htmlType="submit" icon={<SendOutlined />} loading={pending.has('comment')} disabled={!commentText.trim() || commentsLoading || !!commentsError}>发表讨论</Button></div>
              </form> : <p className="pr-empty">登录后可参与讨论。</p>}
              {commentsLoading ? <p className="pr-empty" role="status"><Spin size="small" /> 正在加载讨论…</p> : commentsError ? <Alert type="error" showIcon message={commentsError} action={<Button onClick={() => setCommentsAttempt(value => value + 1)}>重试</Button>} /> : comments.length === 0 ? <p className="pr-empty">暂无讨论，欢迎分享你的看法。</p> : <ul className="pr-comments">
                {comments.map(comment => <li key={comment.id} className="pr-comment">
                  <Avatar className="pr-avatar">{comment.user_name?.charAt(0) || '访'}</Avatar>
                  <div className="pr-comment-body">
                    <div className="pr-comment-meta"><strong>{comment.user_name || '未记录用户'}</strong>{comment.user_department && <span>{comment.user_department}</span>}<time>{dateText(comment.created_at, true)}</time>
                      {user && (user.id === comment.user_id || user.role === 'admin') && <Popconfirm title="确定删除这条讨论？" okText="删除" cancelText="取消" disabled={pending.has(`comment-${comment.id}`)} onConfirm={() => handleDeleteComment(comment.id)}>
                        <Button type="text" danger icon={<DeleteOutlined />} aria-label={`删除 ${comment.user_name || '该用户'} 的讨论`} loading={pending.has(`comment-${comment.id}`)}>删除</Button>
                      </Popconfirm>}
                    </div>
                    <p>{comment.content}</p>
                  </div>
                </li>)}
              </ul>}
            </section>

            {detail.status && <section className="pr-section" {...sectionProps('review')}>
              {heading('review', '审核记录')}
              {detail.history?.length ? <ol className="pr-review">{detail.history.map(event => <li key={event.id} className={`pr-review-${event.to_status}`}><span className="pr-review-dot" /><div><strong>{({ created: '创建草稿', saved: '保存草稿', submitted: '提交审核', approve: '审核通过', reject: '驳回修改', imported: '导入待审', attachment_removed: '移除附件', admin_publish: '管理员直接入库' } as Record<string, string>)[event.action] || event.action} · {statusText[event.to_status]}</strong><p>{event.actor_name} · {dateText(event.created_at, true)}</p>{event.reason && <p className="pr-reject-reason">{event.reason}</p>}</div></li>)}</ol> : <ol className="pr-review">
                <li><span className="pr-review-dot" /><div><strong>{detail.status === 'draft' ? '草稿已创建' : '项目已创建'}</strong><p>{dateText(detail.created_at, true)}</p></div></li>
                <li className={`pr-review-${detail.status}`}><span className="pr-review-dot" /><div><strong>{statusText[detail.status] || detail.status}</strong>
                  <p>{detail.status === 'draft' ? '尚未提交审核' : detail.status === 'pending' ? '等待审核，尚未入库' : (detail.status === 'approved' || detail.status === 'rejected') ? (detail.reviewed_at ? dateText(detail.reviewed_at, true) : detail.status === 'approved' ? '直接入库，无需审核' : '审核时间未记录') : '当前项目状态'}</p>
                  {detail.status === 'rejected' && detail.reject_reason && <p className="pr-reject-reason">驳回原因：{detail.reject_reason}</p>}
                </div></li>
              </ol>}
            </section>}
            <footer className="pr-article-footer"><span>已读至项目末尾</span><Button type="text" onClick={() => goToChapter('overview')}>返回概览 ↑</Button></footer>
          </article>}
        </div>
      </div>
    </div>
  );

  return <ConfigProvider theme={{ token: { colorPrimary: '#155bc4', colorText: '#20242b', colorTextSecondary: '#526072', colorBorder: '#d0dce9', borderRadius: 10, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif' } }} getPopupContainer={trigger => trigger?.parentElement || document.body}>
    {modal ? <Modal open title={detail?.title ? `项目阅读：${detail.title}` : '项目阅读'} footer={null} closable={false} onCancel={close} maskClosable={false} keyboard focusTriggerAfterClose centered width={expanded ? 'calc(100vw - 16px)' : 'min(1200px, calc(100vw - 48px))'} className={`project-reader-modal${expanded ? ' project-reader-expanded' : ''}`} wrapClassName="project-reader-modal-wrap" styles={{ mask: { background: 'rgba(23, 36, 56, 0.50)' } }} afterOpenChange={open => { setOpened(open); if (open) closeButton.current?.focus({ preventScroll: true }); }}>
      {reader}
    </Modal> : reader}
  </ConfigProvider>;
}
