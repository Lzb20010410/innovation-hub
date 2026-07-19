import { Table, Tag, Button, Space, Popconfirm, message, Tabs } from 'antd';
import { EyeOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { innovationAPI } from '../services/api';
import dayjs from 'dayjs';

const statusMap: Record<string, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  pending: { color: 'processing', text: '待审核' },
  reviewing: { color: 'warning', text: '审核中' },
  approved: { color: 'success', text: '已通过' },
  rejected: { color: 'error', text: '已驳回' },
  archived: { color: 'default', text: '已归档' },
};

export default function MyInnovations() {
  const navigate = useNavigate();
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');

  const fetchData = (status?: string) => {
    setLoading(true);
    const params = status && status !== 'all' ? { status } : undefined;
    innovationAPI.getMy(params)
      .then(res => setList(res.data))
      .catch(() => message.error('加载失败'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchData(activeTab); }, [activeTab]);

  const handleDelete = async (id: number) => {
    try {
      await innovationAPI.delete(id);
      message.success('删除成功');
      fetchData(activeTab);
    } catch { message.error('删除失败'); }
  };

  const columns = [
    {
      title: '标题',
      dataIndex: 'title',
      key: 'title',
      ellipsis: true,
      render: (text: string, record: any) => (
        <a onClick={() => navigate(`/detail/${record.id}`)} style={{ fontWeight: 500 }}>{text}</a>
      ),
    },
    { title: '分类', dataIndex: 'category', key: 'category', width: 100,
      render: (text: string) => <Tag color="blue">{text}</Tag>,
    },
    { title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: (status: string) => {
        const s = statusMap[status] || { color: 'default', text: status };
        return <Tag color={s.color}>{s.text}</Tag>;
      },
    },
    { title: '点赞', dataIndex: 'likes_count', key: 'likes_count', width: 70, align: 'center' as const },
    { title: '浏览', dataIndex: 'views_count', key: 'views_count', width: 70, align: 'center' as const },
    { title: '提交时间', dataIndex: 'created_at', key: 'created_at', width: 120,
      render: (text: string) => dayjs(text).format('YYYY-MM-DD'),
    },
    {
      title: '操作',
      key: 'action',
      width: 160,
      render: (_: any, record: any) => (
        <Space size="small">
          <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => navigate(`/detail/${record.id}`)}>
            查看
          </Button>
          {(record.status === 'draft' || record.status === 'rejected') && (
            <Popconfirm title="确定删除？" onConfirm={() => handleDelete(record.id)}>
              <Button type="link" size="small" icon={<DeleteOutlined />} danger>删除</Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div className="section-title" style={{ marginBottom: 0 }}>
          <EditOutlined style={{ color: 'var(--primary)' }} /> 我的投稿
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/submit')} style={{ borderRadius: 8 }}>
          新建投稿
        </Button>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'all', label: '全部' },
          { key: 'draft', label: '草稿' },
          { key: 'pending', label: '待审核' },
          { key: 'approved', label: '已通过' },
          { key: 'rejected', label: '已驳回' },
        ]}
      />

      <Table
        columns={columns}
        dataSource={list}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 10 }}
        style={{ background: '#fff', borderRadius: 12, overflow: 'hidden' }}
      />

      {list.some(item => item.status === 'rejected' && item.reject_reason) && (
        <div style={{ marginTop: 16, padding: 16, background: '#fff7f0', borderRadius: 8, border: '1px solid #ffd8bf' }}>
          <h4 style={{ color: '#d4380d', marginBottom: 8 }}>驳回原因</h4>
          {list.filter(i => i.status === 'rejected' && i.reject_reason).map(i => (
            <div key={i.id} style={{ marginBottom: 8 }}>
              <strong>{i.title}：</strong>{i.reject_reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
