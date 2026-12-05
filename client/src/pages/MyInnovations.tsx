import { Alert, Table, Tag, Button, Space, Popconfirm, message, Tabs } from 'antd';
import { EyeOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { innovationAPI } from '../services/api';
import dayjs from 'dayjs';

const statusMap: Record<string, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  pending: { color: 'processing', text: '待审核' },
  approved: { color: 'success', text: '已通过' },
  rejected: { color: 'error', text: '已驳回' },
};
const errorText = (error: any, fallback: string) => error.response?.data?.error || error.message || fallback;
interface Props {
  refreshKey?: number;
  onProjectChange?: () => void;
}

export default function MyInnovations({ refreshKey = 0, onProjectChange }: Props) {
  const navigate = useNavigate();
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [retry, setRetry] = useState(0);
  const sequence = useRef(0);
  const mounted = useRef(false);
  const deletingRef = useRef(new Set<number>());
  const [deleting, setDeleting] = useState<number[]>([]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const request = ++sequence.current;
    const active = () => !cancelled && request === sequence.current;
    setLoading(true);
    setLoadError('');
    setList([]);
    const params = activeTab !== 'all' ? { status: activeTab } : undefined;
    innovationAPI.getMy(params).then(res => {
      if (active()) setList(res.data);
    }).catch(error => {
      if (active()) setLoadError(errorText(error, '加载投稿失败'));
    }).finally(() => {
      if (active()) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [activeTab, retry, refreshKey]);

  const handleDelete = async (id: number) => {
    if (deletingRef.current.has(id)) return;
    deletingRef.current.add(id);
    setDeleting([...deletingRef.current]);
    try {
      await innovationAPI.delete(id);
      if (!mounted.current) return;
      message.success('删除成功');
      onProjectChange?.();
      // Reload the currently selected tab, not the tab captured before deletion.
      setRetry(value => value + 1);
    } catch (error: any) {
      if (mounted.current) message.error(errorText(error, '删除失败'));
    } finally {
      deletingRef.current.delete(id);
      if (mounted.current) setDeleting([...deletingRef.current]);
    }
  };

  const columns = [
    {
      title: '标题', dataIndex: 'title', key: 'title', ellipsis: true,
      render: (title: string, record: any) => <Link to={`/detail/${record.id}`} style={{ fontWeight: 500 }}>{title}</Link>,
    },
    { title: '分类', dataIndex: 'category', key: 'category', width: 110,
      render: (category: string) => category ? <Tag color="blue">{category}</Tag> : '未填写',
    },
    { title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: (status: string) => {
        const label = statusMap[status] || { color: 'default', text: status };
        return <Tag color={label.color}>{label.text}</Tag>;
      },
    },
    { title: '点赞', dataIndex: 'likes_count', key: 'likes_count', width: 70, align: 'center' as const },
    { title: '浏览', dataIndex: 'views_count', key: 'views_count', width: 70, align: 'center' as const },
    { title: '创建时间', dataIndex: 'created_at', key: 'created_at', width: 120,
      render: (date: string) => date ? dayjs(date).format('YYYY-MM-DD') : '—',
    },
    {
      title: '操作', key: 'action', width: 280,
      render: (_: any, record: any) => (
        <Space size="middle">
          <Link to={`/detail/${record.id}`} aria-label={`查看：${record.title}`}><EyeOutlined /> 查看</Link>
          <Link to={`/submit/${record.id}`} aria-label={`编辑：${record.title}`}>
            <EditOutlined /> {record.status === 'rejected' ? '修改并重提' : record.status === 'pending' ? '修改投稿' : '编辑'}
          </Link>
          {(record.status === 'draft' || record.status === 'rejected') && (
            <Popconfirm title="确定删除这条投稿及其附件？" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" disabled={deleting.includes(record.id)}>
              <Button type="link" size="small" icon={<DeleteOutlined />} danger loading={deleting.includes(record.id)}>删除</Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 className="section-title" style={{ marginBottom: 0 }}><EditOutlined style={{ color: 'var(--primary)' }} /> 我的投稿</h1>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/submit')} style={{ borderRadius: 'var(--radius-sm)' }}>新建投稿</Button>
      </div>
      <Alert type="info" showIcon message="可以继续编辑各状态的投稿" description="修改待审核投稿会替换审核版本；保存为草稿会撤回审核。已通过的项目修改后暂时退出公开成果库，重新提交并通过审核后恢复展示。" style={{ marginBottom: 16 }} />
      <Tabs activeKey={activeTab} onChange={setActiveTab} items={[
        { key: 'all', label: '全部' }, { key: 'draft', label: '草稿' }, { key: 'pending', label: '待审核' },
        { key: 'approved', label: '已通过' }, { key: 'rejected', label: '已驳回' },
      ]} />
      {loadError && <div style={{ marginBottom: 16 }}>
        <Alert type="error" showIcon message={loadError} description="未能加载投稿列表，请重试。" />
        <Button onClick={() => setRetry(value => value + 1)} style={{ marginTop: 12 }}>重试</Button>
      </div>}
      {!loadError && <Table columns={columns} dataSource={list} rowKey="id" loading={loading} pagination={{ pageSize: 10 }} scroll={{ x: 1000 }} locale={{ emptyText: loading ? '正在加载…' : '暂无此状态的投稿' }} style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }} />}
      {list.some(item => item.status === 'rejected' && item.reject_reason) && (
        <Alert type="warning" showIcon message="驳回原因" style={{ marginTop: 16 }} description={
          list.filter(item => item.status === 'rejected' && item.reject_reason).map(item => (
            <div key={item.id} style={{ marginTop: 8 }}><strong>{item.title}：</strong>{item.reject_reason}</div>
          ))
        } />
      )}
    </div>
  );
}
