import { Alert, Button, Input, InputNumber, Pagination, Empty, Spin, Select, Space } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import { innovationAPI } from '../services/api';
import ProjectCard from '../components/ProjectCard';
import type { CollectionProject } from '../components/ProjectCard';
import '../styles/collection.css';

const categories = ['全部', '数字化转型', '绿色节能', '降本增效', '用户体验', '流程优化', '技术创新', '产品创意', '管理改善', '安全环保', '其他'];
const sortOptions = [
  { value: 'latest', label: '最新发布' },
  { value: 'hot', label: '最受欢迎' },
  { value: 'views', label: '浏览最多' },
  { value: 'comments', label: '讨论最多' },
];
const pageSize = 12;

interface Results {
  key: string;
  status: 'loading' | 'success' | 'error';
  items: CollectionProject[];
  total: number;
}

interface QueryChanges {
  search?: string;
  category?: string;
  sort?: string;
  page?: number;
  source_type?: string;
  competition_year?: number | '';
  implementation_status?: string;
}

export default function ExplorePage({ refreshKey = 0 }: { refreshKey?: number }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('search')?.trim().slice(0, 200) || '';
  const requestedCategory = searchParams.get('category') || '全部';
  const category = categories.includes(requestedCategory) ? requestedCategory : '全部';
  const requestedSort = searchParams.get('sort') || 'latest';
  const sort = sortOptions.some(option => option.value === requestedSort) ? requestedSort : 'latest';
  const requestedPage = Number(searchParams.get('page') || 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1000000 ? requestedPage : 1;
  const requestedSource = searchParams.get('source_type') || '';
  const source = ['daily', 'competition'].includes(requestedSource) ? requestedSource : '';
  const requestedStage = searchParams.get('implementation_status') || '';
  const stage = ['idea', 'pilot', 'implemented'].includes(requestedStage) ? requestedStage : '';
  const requestedYear = Number(searchParams.get('competition_year'));
  const year = Number.isInteger(requestedYear) && requestedYear >= 1900 && requestedYear <= new Date().getFullYear() + 1 ? requestedYear : undefined;
  const queryKey = JSON.stringify([search, category, sort, page, source, year, stage]);
  const [draftSearch, setDraftSearch] = useState(search);
  const [attempt, setAttempt] = useState(0);
  const [results, setResults] = useState<Results>({ key: '', status: 'loading', items: [], total: 0 });
  const resultsHeading = useRef<HTMLDivElement>(null);
  const loading = results.key !== queryKey || results.status === 'loading';
  const hasFilters = Boolean(search || category !== '全部' || sort !== 'latest' || page !== 1 || draftSearch || source || year || stage);

  useEffect(() => { setDraftSearch(search); }, [search]);

  useEffect(() => {
    let active = true;
    setResults(previous => previous.key === queryKey && previous.status === 'success'
      ? previous
      : { key: queryKey, status: 'loading', items: [], total: 0 });
    innovationAPI.getList({
      page,
      limit: pageSize,
      sort,
      ...(search ? { search } : {}),
      ...(category !== '全部' ? { category } : {}),
      ...(source ? { source_type: source } : {}),
      ...(year ? { competition_year: year } : {}),
      ...(stage ? { implementation_status: stage } : {}),
    })
      .then(res => {
        if (!active) return;
        const { data, total } = res.data;
        if (!Array.isArray(data) || !Number.isSafeInteger(total) || total < 0) throw new Error('Invalid project list');
        const lastPage = Math.max(1, Math.ceil(total / pageSize));
        if (page > lastPage) {
          setSearchParams(previous => {
            const next = new URLSearchParams(previous);
            if (lastPage === 1) next.delete('page');
            else next.set('page', String(lastPage));
            return next;
          }, { replace: true });
          return;
        }
        setResults({ key: queryKey, status: 'success', items: data, total });
      })
      .catch(() => {
        if (active) setResults({ key: queryKey, status: 'error', items: [], total: 0 });
      });
    return () => { active = false; };
  }, [search, category, sort, page, source, year, stage, queryKey, attempt, refreshKey, setSearchParams]);

  const commitQuery = (changes: QueryChanges) => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      Object.entries(changes).forEach(([key, value]) => {
        if (value === '' || (key === 'category' && value === '全部') || (key === 'sort' && value === 'latest') || (key === 'page' && value === 1)) {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      });
      return next;
    });
  };

  const resetFilters = () => {
    setDraftSearch('');
    commitQuery({ search: '', category: '全部', sort: 'latest', page: 1, source_type: '', competition_year: '', implementation_status: '' });
  };

  return (
    <div className="collection-page">
      <header className="collection-heading">
        <div>
          <span className="collection-eyebrow">EXPLORE THE COLLECTION</span>
          <h1>探索创新成果</h1>
          <p>按关键词与分类查找项目，阅读方案、方法与实践经验。</p>
        </div>
      </header>

      <section className="collection-filters" aria-label="项目搜索与筛选">
        <div className="collection-filter-toolbar">
          <form className="collection-search" role="search" onSubmit={event => {
            event.preventDefault();
            const value = draftSearch.trim().slice(0, 200);
            setDraftSearch(value);
            commitQuery({ search: value, page: 1 });
          }}>
            <Input
              size="large"
              aria-label="搜索项目标题、摘要或关键词"
              placeholder="搜索项目标题、摘要或关键词"
              prefix={<SearchOutlined aria-hidden="true" />}
              value={draftSearch}
              maxLength={200}
              onChange={event => {
                const value = event.target.value;
                setDraftSearch(value);
                if (!value) commitQuery({ search: '', page: 1 });
              }}
              allowClear
            />
            <Button size="large" type="primary" htmlType="submit">搜索</Button>
          </form>
          <div className="collection-sort">
            <label htmlFor="collection-sort-select">排序</label>
            <Select
              id="collection-sort-select"
              aria-label="项目排序"
              value={sort}
              onChange={value => commitQuery({ sort: value, page: 1 })}
              options={sortOptions}
              size="large"
            />
          </div>
        </div>
        <Space wrap className="collection-archive-filters">
          <Space><label htmlFor="collection-source">成果来源</label><Select id="collection-source" aria-label="成果来源" value={source} onChange={value => commitQuery({ source_type: value, page: 1 })} options={[{ value: '', label: '全部来源' }, { value: 'daily', label: '日常创新' }, { value: 'competition', label: '比赛成果' }]} /></Space>
          <Space><label htmlFor="collection-year">比赛年份</label><InputNumber id="collection-year" aria-label="比赛年份" placeholder="不限年份" value={year ?? null} min={1900} max={new Date().getFullYear() + 1} precision={0} onChange={value => { if (value === null || (Number.isInteger(value) && value >= 1900 && value <= new Date().getFullYear() + 1)) commitQuery({ competition_year: value ?? '', page: 1 }); }} /></Space>
          <Space><label htmlFor="collection-stage">实施阶段</label><Select id="collection-stage" aria-label="实施阶段" value={stage} onChange={value => commitQuery({ implementation_status: value, page: 1 })} options={[{ value: '', label: '全部阶段' }, { value: 'idea', label: '构想' }, { value: 'pilot', label: '试点' }, { value: 'implemented', label: '已实施' }]} /></Space>
        </Space>
        <div className="collection-filter-bottom">
          <div className="collection-categories" role="group" aria-label="项目分类">
            {categories.map(item => (
              <Button
                key={item}
                type="text"
                className={`collection-category${category === item ? ' collection-category--active' : ''}`}
                aria-pressed={category === item}
                onClick={() => commitQuery({ category: item, page: 1 })}
              >
                {item}
              </Button>
            ))}
          </div>
          <Button type="link" className="collection-reset" onClick={resetFilters} disabled={!hasFilters}>重置筛选</Button>
        </div>
      </section>

      <section className="collection-section" aria-label="项目搜索结果" aria-busy={loading}>
        <div className="collection-section-heading collection-results-heading" ref={resultsHeading}>
          <h2>项目目录</h2>
          <span className="collection-result-count" role="status" aria-live="polite">
            {loading ? '正在查找项目…' : results.status === 'error' ? '暂时无法获取结果' : `共 ${results.total.toLocaleString('zh-CN')} 个项目`}
          </span>
        </div>
        {loading ? (
          <div className="collection-boundary collection-boundary--results" role="status"><Spin size="large" /><p>正在加载项目…</p></div>
        ) : results.status === 'error' ? (
          <div className="collection-boundary">
            <Alert
              type="error"
              showIcon
              message="项目加载失败"
              description="筛选条件已保留，请检查网络后重试。"
              action={<Button onClick={() => setAttempt(value => value + 1)}>重试</Button>}
            />
          </div>
        ) : results.items.length === 0 ? (
          <div className="collection-boundary collection-boundary--results">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={search || category !== '全部' || source || year || stage ? '没有找到匹配的项目，试试其他关键词或分类。' : '暂无已公开的项目'}>
              {hasFilters && <Button onClick={resetFilters}>浏览全部项目</Button>}
            </Empty>
          </div>
        ) : (
          <>
            <div className="collection-grid">
              {results.items.map(project => <ProjectCard key={project.id} project={project} headingLevel={3} />)}
            </div>
            {results.total > pageSize && (
              <nav className="collection-pagination" aria-label="项目分页">
                <Pagination
                  current={page}
                  total={results.total}
                  pageSize={pageSize}
                  showSizeChanger={false}
                  responsive
                  onChange={value => {
                    commitQuery({ page: value });
                    resultsHeading.current?.scrollIntoView({ block: 'start' });
                  }}
                />
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}
