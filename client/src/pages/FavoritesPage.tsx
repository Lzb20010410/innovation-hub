import { Alert, Button, Empty, Spin } from 'antd';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { innovationAPI } from '../services/api';
import ProjectCard from '../components/ProjectCard';
import type { CollectionProject } from '../components/ProjectCard';
import '../styles/collection.css';

export default function FavoritesPage({ refreshKey = 0 }: { refreshKey?: number }) {
  const [items, setItems] = useState<CollectionProject[]>([]);
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus('loading');
    innovationAPI.getFavorites().then(res => {
      if (!active) return;
      if (!Array.isArray(res.data)) throw new Error('Invalid favorites');
      setItems(res.data); setStatus('success');
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [attempt, refreshKey]);
  return <div className="collection-page">
    <header className="collection-heading"><div><span className="collection-eyebrow">YOUR COLLECTION</span><h1>我的收藏</h1><p>继续阅读值得关注的方案。项目被撤回或权限改变后，将不再显示。</p></div></header>
    {status === 'loading' ? <div className="collection-boundary" role="status"><Spin /><p>正在加载收藏…</p></div>
      : status === 'error' ? <Alert type="error" showIcon message="收藏加载失败" action={<Button onClick={() => setAttempt(value => value + 1)}>重试</Button>} />
      : items.length ? <div className="collection-grid">{items.map(project => <ProjectCard key={project.id} project={project} headingLevel={2} />)}</div>
      : <div className="collection-boundary"><Empty description="暂无可访问的收藏项目"><Link to="/explore">浏览成果目录</Link></Empty></div>}
  </div>;
}
