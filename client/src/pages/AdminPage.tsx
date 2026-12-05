import { Tabs, Table, Tag, Button, Space, Card, Select, message, Modal, Input, Row, Col, Upload, List, Badge, Form, Switch, Alert, Popconfirm } from 'antd';
import {
  CheckOutlined, CloseOutlined, DownloadOutlined, UploadOutlined,
  UserOutlined, FileTextOutlined, BellOutlined, TeamOutlined,
  BarChartOutlined, UserAddOutlined, LikeOutlined, MessageOutlined,
  RobotOutlined, ApiOutlined, ClearOutlined,
} from '@ant-design/icons';
import { useState, useEffect } from 'react';
import { adminAPI, innovationAPI } from '../services/api';
import * as XLSX from 'xlsx';
import dayjs from 'dayjs';
import type { User } from '../App';

interface Props {
  user: User;
}

const statusMap: Record<string, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  pending: { color: 'processing', text: '待审核' },
  approved: { color: 'success', text: '已通过' },
  rejected: { color: 'error', text: '已驳回' },
};

export default function AdminPage({ user }: Props) {
  const [pendingList, setPendingList] = useState<any[]>([]);
  const [allInnovations, setAllInnovations] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [rejectModal, setRejectModal] = useState<{ visible: boolean; id: number | null }>({ visible: false, id: null });
  const [rejectReason, setRejectReason] = useState('');
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [createUserLoading, setCreateUserLoading] = useState(false);
  const [createUserForm] = Form.useForm();
  const [aiConfig, setAiConfig] = useState<any>(null);
  const [aiForm, setAiForm] = useState({ enabled: true, baseUrl: '', model: '', apiKey: '' });
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);

  useEffect(() => {
    loadData();
    if (user.role === 'admin') loadAIConfig();
  }, []);

  const loadAIConfig = () => {
    adminAPI.getAIConfig().then(res => {
      setAiConfig(res.data);
      setAiForm({ enabled: res.data.enabled, baseUrl: res.data.baseUrl, model: res.data.model, apiKey: '' });
    }).catch(() => {});
  };

  const handleSaveAI = async () => {
    setAiSaving(true);
    try {
      const payload: any = { enabled: aiForm.enabled };
      if (aiForm.baseUrl.trim()) payload.baseUrl = aiForm.baseUrl.trim();
      if (aiForm.model.trim()) payload.model = aiForm.model.trim();
      if (aiForm.apiKey.trim()) payload.apiKey = aiForm.apiKey.trim();
      const res = await adminAPI.updateAIConfig(payload);
      setAiConfig(res.data);
      setAiForm(f => ({ ...f, apiKey: '' }));
      message.success('AI 配置已保存');
    } catch (err: any) {
      message.error(err.response?.data?.error || '保存失败');
    } finally { setAiSaving(false); }
  };

  const handleClearKey = async () => {
    try {
      const res = await adminAPI.updateAIConfig({ clearKey: true });
      setAiConfig(res.data);
      setAiForm(f => ({ ...f, apiKey: '' }));
      message.success('已清除密钥，回退到本地兜底模式');
    } catch (err: any) { message.error(err.response?.data?.error || '操作失败'); }
  };

  const handleTestAI = async () => {
    setAiTesting(true);
    try {
      const res = await adminAPI.testAIConfig();
      if (res.data.ok) message.success(res.data.message);
      else message.warning(res.data.message);
    } catch (err: any) {
      message.error(err.response?.data?.error || '测试失败');
    } finally { setAiTesting(false); }
  };

  const loadData = () => {
    setLoading(true);
    Promise.all([
      innovationAPI.getPending().catch(() => ({ data: [] })),
      user.role === 'admin' ? adminAPI.getUsers().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      user.role === 'admin' ? adminAPI.getInnovations().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      adminAPI.getNotifications().catch(() => ({ data: { notifications: [], unread: 0 } })),
      innovationAPI.getStats().catch(() => ({ data: {} })),
    ]).then(([pendingRes, usersRes, allRes, notifRes, statsRes]) => {
      setPendingList(pendingRes.data);
      setUsers(usersRes.data);
      setAllInnovations(allRes.data);
      setNotifications(notifRes.data.notifications);
      setUnread(notifRes.data.unread);
      setStats(statsRes.data);
    }).finally(() => setLoading(false));
  };

  const handleReview = async (id: number, action: string) => {
    if (action === 'reject') {
      setRejectModal({ visible: true, id });
      return;
    }
    try {
      await innovationAPI.review(id, { action: 'approve' });
      message.success('已通过');
      loadData();
    } catch { message.error('操作失败'); }
  };

  const handleRejectConfirm = async () => {
    if (!rejectModal.id) return;
    try {
      await innovationAPI.review(rejectModal.id, { action: 'reject', reject_reason: rejectReason });
      message.success('已驳回');
      setRejectModal({ visible: false, id: null });
      setRejectReason('');
      loadData();
    } catch { message.error('操作失败'); }
  };

  const handleRoleChange = async (userId: number, role: string) => {
    try {
      await adminAPI.updateUserRole(userId, role);
      message.success('角色更新成功');
      loadData();
    } catch { message.error('更新失败'); }
  };

  const handleCreateUser = async () => {
    try {
      const values = await createUserForm.validateFields();
      setCreateUserLoading(true);
      await adminAPI.createUser(values);
      message.success('用户创建成功');
      setCreateUserOpen(false);
      createUserForm.resetFields();
      loadData();
    } catch (err: any) {
      if (err.response) message.error(err.response.data?.error || '创建失败');
    } finally {
      setCreateUserLoading(false);
    }
  };

  const handleExport = async () => {
    try {
      const res = await adminAPI.exportExcel('approved');
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `创新规划_${dayjs().format('YYYYMMDD')}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
      message.success('导出成功');
    } catch { message.error('导出失败'); }
  };

  const handleImport = (file: File) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const wb = XLSX.read(e.target?.result, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const data = XLSX.utils.sheet_to_json(ws);
        if (data.length === 0) { message.warning('文件为空'); return; }
        const res = await adminAPI.importExcel(data);
        message.success(res.data.message);
        loadData();
      } catch { message.error('导入失败，请检查文件格式'); }
    };
    reader.readAsBinaryString(file);
    return false;
  };

  const handleMarkAllRead = async () => {
    try {
      await adminAPI.markAllRead();
      setUnread(0);
      setNotifications(prev => prev.map(n => ({ ...n, is_read: 1 })));
      message.success('已全部标记为已读');
    } catch { message.error('操作失败'); }
  };

  const pendingColumns = [
    { title: '标题', dataIndex: 'title', key: 'title', ellipsis: true },
    { title: '提交人', dataIndex: 'author_name', key: 'author_name', width: 100 },
    { title: '部门', dataIndex: 'author_department', key: 'dept', width: 100 },
    { title: '分类', dataIndex: 'category', key: 'category', width: 100,
      render: (t: string) => <Tag color="blue">{t}</Tag> },
    { title: '提交时间', dataIndex: 'created_at', key: 'time', width: 120,
      render: (t: string) => dayjs(t).format('YYYY-MM-DD') },
    { title: '操作', key: 'action', width: 180,
      render: (_: any, r: any) => (
        <Space>
          <Button type="primary" size="small" icon={<CheckOutlined />} onClick={() => handleReview(r.id, 'approve')}>通过</Button>
          <Button danger size="small" icon={<CloseOutlined />} onClick={() => handleReview(r.id, 'reject')}>驳回</Button>
        </Space>
      ),
    },
  ];

  const userColumns = [
    { title: '用户名', dataIndex: 'username', key: 'username' },
    { title: '姓名', dataIndex: 'display_name', key: 'display_name' },
    { title: '部门', dataIndex: 'department', key: 'department' },
    { title: '邮箱', dataIndex: 'email', key: 'email', ellipsis: true },
    { title: '角色', dataIndex: 'role', key: 'role', width: 140,
      render: (role: string, record: any) => (
        <Select value={role} size="small" style={{ width: 120 }}
          onChange={(val) => handleRoleChange(record.id, val)}
          disabled={record.id === user.id}
        >
          <Select.Option value="user">普通用户</Select.Option>
          <Select.Option value="reviewer">评审员</Select.Option>
          <Select.Option value="admin">管理员</Select.Option>
        </Select>
      ),
    },
    { title: '注册时间', dataIndex: 'created_at', key: 'created_at', width: 120,
      render: (t: string) => dayjs(t).format('YYYY-MM-DD') },
  ];

  const allColumns = [
    { title: '标题', dataIndex: 'title', key: 'title', ellipsis: true },
    { title: '作者', dataIndex: 'author_name', key: 'author_name', width: 90 },
    { title: '分类', dataIndex: 'category', key: 'category', width: 100, render: (t: string) => <Tag>{t}</Tag> },
    { title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: (s: string) => { const st = statusMap[s] || { color: 'default', text: s }; return <Tag color={st.color}>{st.text}</Tag>; }},
    { title: '点赞', dataIndex: 'likes_count', key: 'likes', width: 60, align: 'center' as const },
    { title: '浏览', dataIndex: 'views_count', key: 'views', width: 60, align: 'center' as const },
    { title: '时间', dataIndex: 'created_at', key: 'time', width: 110, render: (t: string) => dayjs(t).format('YYYY-MM-DD') },
  ];

  const tabItems = [
    {
      key: 'review',
      label: <span><FileTextOutlined /> 待审核 <Badge count={pendingList.length} size="small" style={{ marginLeft: 4 }} /></span>,
      children: (
        <Table columns={pendingColumns} dataSource={pendingList} rowKey="id" loading={loading}
          pagination={false} style={{ background: '#fff', borderRadius: 8 }} />
      ),
    },
    ...(user.role === 'admin' ? [{
      key: 'stats',
      label: <span><BarChartOutlined /> 数据统计</span>,
      children: (
        <div>
          <Row gutter={16} style={{ marginBottom: 24 }}>
            {[
              { title: '创新方案', value: stats?.totalInnovations || 0, icon: <FileTextOutlined />, bg: 'var(--primary-bg)', color: 'var(--primary)' },
              { title: '用户总数', value: stats?.totalUsers || 0, icon: <TeamOutlined />, bg: '#ecfdf5', color: '#10b981' },
              { title: '总点赞数', value: stats?.totalLikes || 0, icon: <LikeOutlined />, bg: '#fdf2f8', color: '#ec4899' },
              { title: '总评论数', value: stats?.totalComments || 0, icon: <MessageOutlined />, bg: '#fffbeb', color: '#f59e0b' },
            ].map(s => (
              <Col xs={12} lg={6} key={s.title} style={{ marginBottom: 16 }}>
                <div className="admin-stat-card">
                  <div className="admin-stat-icon" style={{ background: s.bg, color: s.color }}>{s.icon}</div>
                  <div className="admin-stat-meta">
                    <div className="admin-stat-num">{s.value.toLocaleString()}</div>
                    <div className="admin-stat-label">{s.title}</div>
                  </div>
                </div>
              </Col>
            ))}
          </Row>
          {stats?.categoryStats && (
            <div className="admin-panel">
              <div className="admin-panel-title">分类分布</div>
              {stats.categoryStats.map((c: any) => (
                <div className="admin-cat-row" key={c.category}>
                  <span className="admin-cat-label">{c.category}</span>
                  <div className="admin-cat-track">
                    <div
                      className="admin-cat-fill"
                      style={{ width: `${Math.min(100, (c.count / (stats.totalInnovations || 1)) * 100)}%` }}
                    >
                      {c.count}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ),
    }] : []),
    ...(user.role === 'admin' ? [{
      key: 'innovations',
      label: <span><FileTextOutlined /> 全部方案</span>,
      children: (
        <div>
          <Space style={{ marginBottom: 16 }}>
            <Button icon={<DownloadOutlined />} onClick={handleExport}>导出 Excel</Button>
            <Upload accept=".xlsx,.xls" showUploadList={false} beforeUpload={handleImport}>
              <Button icon={<UploadOutlined />}>导入 Excel</Button>
            </Upload>
          </Space>
          <Table columns={allColumns} dataSource={allInnovations} rowKey="id" loading={loading}
            pagination={{ pageSize: 15 }} style={{ background: '#fff', borderRadius: 8 }} />
        </div>
      ),
    }] : []),
    ...(user.role === 'admin' ? [{
      key: 'users',
      label: <span><TeamOutlined /> 用户管理</span>,
      children: (
        <div>
          <Button type="primary" icon={<UserAddOutlined />} onClick={() => setCreateUserOpen(true)}
            style={{ marginBottom: 16, borderRadius: 8 }}>
            创建用户
          </Button>
          <Table columns={userColumns} dataSource={users} rowKey="id" loading={loading}
            pagination={{ pageSize: 15 }} style={{ background: '#fff', borderRadius: 8 }} />
        </div>
      ),
    }] : []),
    ...(user.role === 'admin' ? [{
      key: 'ai',
      label: <span><RobotOutlined /> AI 设置</span>,
      children: (
        <div style={{ maxWidth: 680 }}>
          {aiConfig && (
            <Alert
              style={{ marginBottom: 20, borderRadius: 10 }}
              showIcon
              type={aiConfig.mode === 'real' ? 'success' : aiConfig.mode === 'local' ? 'warning' : 'info'}
              message={aiConfig.mode === 'real' ? '真实 AI 模式' : aiConfig.mode === 'local' ? '本地兜底模式' : 'AI 功能未启用'}
              description={
                aiConfig.mode === 'real'
                  ? `已配置密钥，AI 返回模型 ${aiConfig.model} 的真实结果。`
                  : aiConfig.mode === 'local'
                  ? '未配置有效 API Key，AI 返回预设模板建议。填入密钥并保存后即为真实 AI。'
                  : 'AI 功能已关闭，全站 AI 建议、分析、问答均不可用。'
              }
            />
          )}

          <div className="admin-panel">
            <div className="admin-panel-title">AI 服务配置</div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 18, borderBottom: '1px solid var(--border-light)', marginBottom: 20 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)' }}>启用 AI 功能</div>
                <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 2 }}>关闭后，全站 AI 建议 / 分析 / 问答将不可用</div>
              </div>
              <Switch checked={aiForm.enabled} onChange={v => setAiForm({ ...aiForm, enabled: v })} />
            </div>

            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>接口地址 Base URL</div>
              <Input
                value={aiForm.baseUrl}
                onChange={e => setAiForm({ ...aiForm, baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
                style={{ borderRadius: 8 }}
              />
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 6 }}>OpenAI 兼容接口地址，可指向官方或第三方兼容端点</div>
            </div>

            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>模型名称</div>
              <Input
                value={aiForm.model}
                onChange={e => setAiForm({ ...aiForm, model: e.target.value })}
                placeholder="gpt-3.5-turbo"
                style={{ borderRadius: 8 }}
              />
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 6 }}>调用的模型，如 gpt-3.5-turbo、gpt-4o-mini 等</div>
            </div>

            <div style={{ marginBottom: 24 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>API Key</div>
              <Input.Password
                value={aiForm.apiKey}
                onChange={e => setAiForm({ ...aiForm, apiKey: e.target.value })}
                placeholder={aiConfig?.hasValidKey ? `当前已配置（${aiConfig.keyPreview}），留空保持不变` : '请输入 API Key'}
                style={{ borderRadius: 8 }}
                autoComplete="new-password"
              />
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 6 }}>
                密钥仅保存在服务器本地数据库，不会完整回传浏览器；留空表示不修改。
                {aiConfig?.hasValidKey && (
                  <Popconfirm title="确定清除密钥？" description="清除后回退到本地兜底模式" onConfirm={handleClearKey} okText="清除" cancelText="取消">
                    <Button type="link" size="small" danger icon={<ClearOutlined />} style={{ padding: 0, marginLeft: 4 }}>清除密钥</Button>
                  </Popconfirm>
                )}
              </div>
            </div>

            <Space>
              <Button type="primary" icon={<CheckOutlined />} onClick={handleSaveAI} loading={aiSaving} style={{ borderRadius: 8 }}>
                保存配置
              </Button>
              <Button icon={<ApiOutlined />} onClick={handleTestAI} loading={aiTesting} style={{ borderRadius: 8 }}>
                测试连接
              </Button>
            </Space>
          </div>
        </div>
      ),
    }] : []),
    {
      key: 'notifications',
      label: <span><BellOutlined /> 通知 <Badge count={unread} size="small" style={{ marginLeft: 4 }} /></span>,
      children: (
        <div>
          {unread > 0 && (
            <Button type="link" onClick={handleMarkAllRead} style={{ marginBottom: 12 }}>全部标为已读</Button>
          )}
          <List
            dataSource={notifications}
            renderItem={(item: any) => (
              <List.Item style={{ background: item.is_read ? '#fff' : 'var(--primary-bg)', padding: '12px 16px', borderRadius: 8, marginBottom: 8 }}>
                <List.Item.Meta
                  avatar={<BellOutlined style={{ fontSize: 20, color: item.is_read ? 'var(--text-tertiary)' : 'var(--primary)' }} />}
                  title={<span style={{ fontWeight: item.is_read ? 400 : 600 }}>{item.title}</span>}
                  description={
                    <div>
                      <div>{item.content}</div>
                      <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>{dayjs(item.created_at).format('YYYY-MM-DD HH:mm')}</div>
                    </div>
                  }
                />
              </List.Item>
            )}
            locale={{ emptyText: '暂无通知' }}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="page-container">
      <div className="section-title">
        <UserOutlined style={{ color: 'var(--primary)' }} /> {user.role === 'admin' ? '管理后台' : '评审中心'}
      </div>
      <Card style={{ borderRadius: 12 }}>
        <Tabs items={tabItems} />
      </Card>

      <Modal
        title="驳回原因"
        open={rejectModal.visible}
        onOk={handleRejectConfirm}
        onCancel={() => { setRejectModal({ visible: false, id: null }); setRejectReason(''); }}
        okText="确认驳回"
        cancelText="取消"
      >
        <Input.TextArea
          value={rejectReason}
          onChange={e => setRejectReason(e.target.value)}
          placeholder="请输入驳回原因..."
          rows={4}
        />
      </Modal>

      <Modal
        title="创建用户"
        open={createUserOpen}
        onOk={handleCreateUser}
        onCancel={() => { setCreateUserOpen(false); createUserForm.resetFields(); }}
        confirmLoading={createUserLoading}
        okText="创建"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={createUserForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input placeholder="登录用户名" />
          </Form.Item>
          <Form.Item name="password" label="初始密码" rules={[{ required: true, message: '请输入密码' }, { min: 8, message: '至少8位' }]}>
            <Input.Password placeholder="至少8位" />
          </Form.Item>
          <Form.Item name="display_name" label="姓名" rules={[{ required: true, message: '请输入姓名' }]}>
            <Input placeholder="显示名称" />
          </Form.Item>
          <Form.Item name="department" label="部门">
            <Input placeholder="所属部门" />
          </Form.Item>
          <Form.Item name="email" label="邮箱">
            <Input placeholder="邮箱（选填）" />
          </Form.Item>
          <Form.Item name="role" label="角色" initialValue="user">
            <Select>
              <Select.Option value="user">普通用户</Select.Option>
              <Select.Option value="reviewer">评审员</Select.Option>
              <Select.Option value="admin">管理员</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
