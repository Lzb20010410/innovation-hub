import { Row, Col, Card, Input, Pagination, Empty, Spin, Select } from 'antd';
import {
  SearchOutlined,
  EyeOutlined,
  LikeOutlined,
  MessageOutlined,
  UserOutlined,
  FireOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { innovationAPI } from '../services/api';

const categories = ['全部', '数字化转型', '绿色节能', '降本增效', '用户体验', '流程优化', '技术创新', '产品创意', '管理改善', '安全环保', '其他'];

const categoryColors: Record<string, string> = {
  '流程优化': '#3b82f6', '技术创新': '#8b5cf6', '产品创意': '#ec4899',
  '管理改善': '#f59e0b', '降本增效': '#10b981', '安全环保': '#06b6d4',
  '数字化转型': '#4f46e5', '绿色节能': '#22c55e', '用户体验': '#f43f5e', '其他': '#64748b',
};
const categoryBgs: Record<string, string> = {
  '流程优化': '#eff6ff', '技术创新': '#f5f3ff', '产品创意': '#fdf2f8',
  '管理改善': '#fffbeb', '降本增效': '#ecfdf5', '安全环保': '#ecfeff',
  '数字化转型': '#eef2ff', '绿色节能': '#f0fdf4', '用户体验': '#fff1f2', '其他': '#f8fafc',
};

const sortOptions = [
  { value: 'latest', label: '最新发布' },
  { value: 'hot', label: '最受欢迎' },
  { value: 'views', label: '浏览最多' },
  { value: 'comments', label: '讨论最多' },
];

export default function ExplorePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [list, setList] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [category, setCategory] = useState(searchParams.get('category') || '全部');
  const [sort, setSort] = useState('latest');

  const fetchData = (p: number = page) => {
    setLoading(true);
    const params: any = { page: p, limit: 12, sort };
    if (category !== '全部') params.category = category;
    if (search) params.search = search;
    innovationAPI.getList(params)
      .then(res => { setList(res.data.data); setTotal(res.data.total); })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchData(1); setPage(1); }, [category, sort]);

  const handleSearch = () => { setPage(1); fetchData(1); };
  const handlePageChange = (p: number) => {
    setPage(p); fetchData(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getDaysAgo = (dateStr: string) => {
    const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
    if (days <= 0) return '今天';
    if (days < 7) return `${days}天前`;
    return `${Math.floor(days / 7)}周前`;
  };

  const featured = list.length > 0 ? list[0] : null;
  const rest = list.slice(1);

  return (
    <div className="page-container">
      <div className="explore-header">
        <h1>探索创新建议</h1>
        <p>发现来自全公司的优质创新想法</p>
      </div>

      <div className="explore-search">
        <Input
          size="large"
          placeholder="搜索建议标题、关键词..."
          prefix={<SearchOutlined style={{ color: 'var(--text-tertiary)' }} />}
          value={search}
          onChange={e => setSearch(e.target.value)}
          onPressEnter={handleSearch}
          allowClear
          style={{ borderRadius: 10, height: 46, border: '1px solid var(--border)', fontSize: 15 }}
        />
      </div>

      <div className="explore-tabs">
        {categories.map(cat => (
          <div
            key={cat}
            className={`explore-tab ${category === cat ? 'explore-tab-active' : ''}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </div>
        ))}
        <Select
          value={sort}
          onChange={setSort}
          options={sortOptions}
          className="explore-sort-btn"
          variant="borderless"
          style={{ fontSize: 13 }}
        />
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}><Spin size="large" /></div>
      ) : list.length === 0 ? (
        <Empty description="暂无创新方案" style={{ padding: 80 }} />
      ) : (
        <>
          <Row gutter={[20, 20]}>
            {/* 精选大卡片 */}
            {featured && (
              <Col xs={24} lg={14}>
                <Card
                  className="featured-card fade-in-up"
                  hoverable
                  onClick={() => navigate(`/detail/${featured.id}`)}
                  style={{ height: '100%', cursor: 'pointer' }}
                >
                  <div className="card-top-row">
                    <span className="card-category" style={{ background: categoryBgs[featured.category], color: categoryColors[featured.category] }}>
                      {featured.category}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 600 }}>
                      <CheckCircleOutlined /> 精选
                    </span>
                  </div>
                  <div className="card-title">{featured.title}</div>
                  <div className="card-summary">{featured.summary}</div>
                  <div className="card-footer">
                    <span className="card-author">
                      <span className="card-author-avatar">{featured.author_name?.charAt(0)}</span>
                      {featured.author_name}
                      {featured.author_department && <span style={{ color: 'var(--text-tertiary)' }}> · {featured.author_department}</span>}
                    </span>
                    <div className="card-stats">
                      <span><LikeOutlined /> {featured.likes_count}</span>
                      <span><EyeOutlined /> {featured.views_count >= 1000 ? `${(featured.views_count / 1000).toFixed(1)}k` : featured.views_count}</span>
                    </div>
                  </div>
                </Card>
              </Col>
            )}

            {/* 右侧小卡片 */}
            <Col xs={24} lg={10}>
              <Row gutter={[12, 12]}>
                {rest.slice(0, 3).map((item, index) => (
                  <Col span={24} key={item.id}>
                    <Card
                      className="innovation-card fade-in-up"
                      style={{ animationDelay: `${index * 0.08}s`, cursor: 'pointer' }}
                      hoverable
                      onClick={() => navigate(`/detail/${item.id}`)}
                    >
                      <div className="card-top-row">
                        <span className="card-category" style={{ background: categoryBgs[item.category], color: categoryColors[item.category] }}>
                          {item.category}
                        </span>
                        <span className="card-badge">{getDaysAgo(item.created_at)}</span>
                      </div>
                      <div className="card-title">{item.title}</div>
                      <div className="card-summary" style={{ WebkitLineClamp: 2 }}>{item.summary}</div>
                      <div className="card-footer">
                        <span className="card-author">
                          <span className="card-author-avatar">{item.author_name?.charAt(0)}</span>
                          {item.author_name}
                        </span>
                        <div className="card-stats">
                          <span><LikeOutlined /> {item.likes_count}</span>
                        </div>
                      </div>
                    </Card>
                  </Col>
                ))}
              </Row>
            </Col>
          </Row>

          {/* 剩余卡片 */}
          {rest.length > 3 && (
            <Row gutter={[16, 16]} style={{ marginTop: 20 }}>
              {rest.slice(3).map((item, index) => (
                <Col xs={24} sm={12} lg={8} key={item.id}>
                  <Card
                    className="innovation-card fade-in-up"
                    style={{ animationDelay: `${index * 0.05}s`, cursor: 'pointer' }}
                    hoverable
                    onClick={() => navigate(`/detail/${item.id}`)}
                  >
                    <div className="card-top-row">
                      <span className="card-category" style={{ background: categoryBgs[item.category], color: categoryColors[item.category] }}>
                        {item.category}
                      </span>
                      <span className="card-badge">
                        {item.status === 'approved' && <><CheckCircleOutlined /> 已通过</>}
                        {' '}{getDaysAgo(item.created_at)}
                      </span>
                    </div>
                    <div className="card-title">{item.title}</div>
                    <div className="card-summary">{item.summary}</div>
                    <div className="card-footer">
                      <span className="card-author">
                        <span className="card-author-avatar">{item.author_name?.charAt(0)}</span>
                        {item.author_name}
                      </span>
                      <div className="card-stats">
                        <span><LikeOutlined /> {item.likes_count}</span>
                        <span><EyeOutlined /> {item.views_count}</span>
                      </div>
                    </div>
                  </Card>
                </Col>
              ))}
            </Row>
          )}

          {total > 12 && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 32 }}>
              <Pagination current={page} total={total} pageSize={12} onChange={handlePageChange} showSizeChanger={false} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
