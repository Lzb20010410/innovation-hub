import { ArrowRightOutlined, EyeOutlined, LikeOutlined, MessageOutlined } from '@ant-design/icons';
import { useId } from 'react';
import { Link, useLocation } from 'react-router-dom';
import ProjectArtwork from './ProjectArtwork';

export interface CollectionProject {
  id: number;
  title: string;
  summary?: string | null;
  category?: string | null;
  author_name?: string | null;
  author_department?: string | null;
  created_at?: string | null;
  likes_count?: number | null;
  comments_count?: number | null;
  views_count?: number | null;
}

interface Props {
  project: CollectionProject;
  variant?: 'card' | 'featured';
  headingLevel?: 2 | 3;
}

export default function ProjectCard({ project, variant = 'card', headingLevel = 3 }: Props) {
  const location = useLocation();
  const titleId = useId();
  const featured = variant === 'featured';
  const Heading = featured || headingLevel === 2 ? 'h2' : 'h3';
  const date = project.created_at?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const metrics = [
    { label: '赞', value: project.likes_count, icon: <LikeOutlined aria-hidden="true" /> },
    { label: '讨论', value: project.comments_count, icon: <MessageOutlined aria-hidden="true" /> },
    { label: '浏览', value: project.views_count, icon: <EyeOutlined aria-hidden="true" /> },
  ];

  return (
    <article className={`project-card${featured ? ' project-card--featured' : ''}`}>
      <Link
        className="project-card-link"
        to={`/detail/${project.id}`}
        state={{ backgroundLocation: location }}
        aria-labelledby={titleId}
      >
        <ProjectArtwork category={project.category} />
        <div className="project-card-body">
          <div className="project-card-meta">
            {featured && <span className="project-card-feature-label">热门项目</span>}
            <span className="project-card-category">{project.category || '未分类'}</span>
            {date && <time dateTime={date} title="投稿日期">{date.replace(/-/g, '.')}</time>}
          </div>
          <Heading className="project-card-title" id={titleId}>{project.title}</Heading>
          <p className="project-card-summary">{project.summary || '暂无项目摘要，可打开详情了解更多。'}</p>
          <div className="project-card-author">
            <span>{project.author_name || '作者信息暂缺'}</span>
            {project.author_department && <span>{project.author_department}</span>}
          </div>
          <div className="project-card-footer">
            <div className="project-card-metrics">
              {metrics.map(({ label, value, icon }) => (
                <span key={label} title={`${label}：${value ?? '暂无数据'}`}>
                  {icon}<span>{value == null ? '—' : value.toLocaleString('zh-CN')} {label}</span>
                </span>
              ))}
            </div>
            {!featured && <ArrowRightOutlined className="project-card-arrow" aria-hidden="true" />}
          </div>
          {featured && <span className="project-card-read">查看完整项目 <ArrowRightOutlined aria-hidden="true" /></span>}
        </div>
      </Link>
    </article>
  );
}
