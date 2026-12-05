import { Tabs, Table, Tag, Button, Space, Card, Select, message, Modal, Input, Row, Col, Upload, List, Badge, Form, Switch, Alert, Popconfirm } from 'antd';
import {
  CheckOutlined, CloseOutlined, DownloadOutlined, UploadOutlined,
  UserOutlined, FileTextOutlined, BellOutlined, TeamOutlined,
  BarChartOutlined, UserAddOutlined, LikeOutlined, MessageOutlined,
  RobotOutlined, ApiOutlined, ClearOutlined,
} from '@ant-design/icons';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { adminAPI, innovationAPI } from '../services/api';
import dayjs from 'dayjs';
import type { User } from '../App';

interface Props {
  user: User;
  onProjectChange?: () => void;
}

const statusMap: Record<string, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  pending: { color: 'processing', text: '待审核' },
  approved: { color: 'success', text: '已通过' },
  rejected: { color: 'error', text: '已驳回' },
};

export default function AdminPage({ user, onProjectChange }: Props) {
  const [pendingList, setPendingList] = useState<any[]>([]);
  const [allInnovations, setAllInnovations] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [rejectModal, setRejectModal] = useState<{ visible: boolean; id: number | null; revision?: number }>({ visible: false, id: null });
  const [dataError, setDataError] = useState(false);
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const sequence = useRef(0);
  const alive = useRef(true);
  const [importPreview, setImportPreview] = useState<{ data: any[]; valid: boolean; errors: any[] } | null>(null);
  const [resetUser, setResetUser] = useState<any>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [aiError, setAiError] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [createUserLoading, setCreateUserLoading] = useState(false);
  const [createUserForm] = Form.useForm();
  const [aiConfig, setAiConfig] = useState<any>(null);
  const [aiForm, setAiForm] = useState({ enabled: true, baseUrl: '', model: '', apiKey: '' });
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);

  useEffect(() => {
    alive.current = true;
    loadData();
    if (user.role === 'admin') loadAIConfig();
    return () => { alive.current = false; sequence.current++; };
  }, [user.id, user.role]);

  const perform = async (action: () => Promise<void>) => {
    if (operation.current) return;
    operation.current = true; setBusy(true);
    try { await action(); }
    catch (err: any) { if (alive.current) message.error(err.response?.data?.error || err.message || '操作失败，请稍后重试'); }
    finally { operation.current = false; if (alive.current) setBusy(false); }
  };

  const loadAIConfig = () => {
    setAiError(false);
    adminAPI.getAIConfig().then(res => {
      if (!alive.current) return;
      setAiConfig(res.data);
      setAiForm({ enabled: res.data.enabled, baseUrl: res.data.baseUrl, model: res.data.model, apiKey: '' });
    }).catch(() => { if (alive.current) setAiError(true); });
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
      message.success('已清除密钥，回退到本地模板模式');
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

  const loadData = async () => {
    const request = ++sequence.current;
    setLoading(true); setDataError(false);
    try {
      const [pendingRes, usersRes, allRes, notifRes, statsRes] = await Promise.all([
        innovationAPI.getPending(),
        user.role === 'admin' ? adminAPI.getUsers() : Promise.resolve({ data: [] }),
        user.role === 'admin' ? adminAPI.getInnovations() : Promise.resolve({ data: [] }),
        adminAPI.getNotifications(), innovationAPI.getStats(),
      ]);
      if (!alive.current || request !== sequence.current) return;
      setPendingList(pendingRes.data); setUsers(usersRes.data); setAllInnovations(allRes.data);
      setNotifications(notifRes.data.notifications); setUnread(notifRes.data.unread); setStats(statsRes.data);
    } catch { if (alive.current && request === sequence.current) setDataError(true); }
    finally { if (alive.current && request === sequence.current) setLoading(false); }
  };

  const handleReview = async (project: any, action: string) => {
    if (action === 'reject') {
      setRejectModal({ visible: true, id: project.id, revision: project.revision });
      return;
    }
    await perform(async () => {
      await innovationAPI.review(project.id, { action: 'approve', revision: project.revision });
      if (!alive.current) return;
      message.success('已通过'); onProjectChange?.(); await loadData();
    });
  };

  const handleRejectConfirm = async () => {
    if (!rejectModal.id) return;
    if (!rejectReason.trim()) { message.warning('请填写驳回原因，帮助作者修改后重新提交'); return; }
    await perform(async () => {
      await innovationAPI.review(rejectModal.id!, { action: 'reject', reject_reason: rejectReason.trim(), revision: rejectModal.revision });
      if (!alive.current) return;
      message.success('已驳回'); setRejectModal({ visible: false, id: null }); setRejectReason('');
      onProjectChange?.(); await loadData();
    });
  };

  const handleRoleChange = (userId: number, role: string) => perform(async () => {
    await adminAPI.updateUserRole(userId, role);
    message.success('角色已更新，权限立即生效'); await loadData();
  });

  const handleStatusChange = (record: any) => perform(async () => {
    await adminAPI.updateUserStatus(record.id, !record.is_active);
    message.success(record.is_active ? '账号已停用，所有旧会话已撤销' : '账号已启用'); await loadData();
  });

  const handleResetPassword = () => perform(async () => {
    if (!resetPassword || resetPassword.length < 8 || new TextEncoder().encode(resetPassword).length > 72) {
      message.warning('请输入至少 8 位且不超过 72 个 UTF-8 字节的密码'); return;
    }
    await adminAPI.resetUserPassword(resetUser.id, resetPassword);
    message.success('密码已重置，所有旧会话已撤销；请通过安全渠道告知该用户');
    setResetUser(null); setResetPassword('');
  });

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

  const handleImport = async (file: File) => {
    await perform(async () => {
      if (!/\.(xlsx|xls)$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
        message.warning('请选择不超过 5 MB 的 Excel 文件'); return;
      }
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', sheetRows: 202 });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error('文件中没有工作表');
      if (sheet['!fullref']) throw new Error('工作表超过 200 行，请拆分后导入');
      const data = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      if (!data.length || data.length > 200) throw new Error('每次导入需包含 1 至 200 行项目');
      const res = await adminAPI.importExcel(data, 'preview');
      if (alive.current) setImportPreview({ data, valid: res.data.valid, errors: res.data.errors });
    });
    return false;
  };

  const handleImportConfirm = () => perform(async () => {
    if (!importPreview?.valid) return;
    const res = await adminAPI.importExcel(importPreview.data, 'confirm');
    if (!alive.current) return;
    message.success(res.data.message); setImportPreview(null); onProjectChange?.(); await loadData();
  });

  const handleTemplate = () => perform(async () => {
    const XLSX = await import('xlsx');
    const columns = ['标题', '摘要', '详细内容', '分类', '标签', '来源', '比赛年份', '比赛名称', '奖项', '团队成员', '项目部门', '实施状态', '实际成效'];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([columns]), '创新成果');
    XLSX.writeFile(workbook, '创新成果导入模板.xlsx');
  });

  const handleMarkAllRead = async () => {
    try {
      await adminAPI.markAllRead();
      setUnread(0);
      setNotifications(prev => prev.map(n => ({ ...n, is_read: 1 })));
      message.success('已全部标记为已读');
    } catch { message.error('操作失败'); }
  };

  const pendingColumns = [
    { title: '标题', dataIndex: 'title', key: 'title', ellipsis: true, render: (title: string, record: any) => <Link to={`/detail/${record.id}`}>{title}</Link> },
    { title: '提交人', dataIndex: 'author_name', key: 'author_name', width: 100 },
    { title: '部门', dataIndex: 'author_department', key: 'dept', width: 100 },
    { title: '分类', dataIndex: 'category', key: 'category', width: 100,
      render: (t: string) => <Tag color="blue">{t}</Tag> },
    { title: '提交时间', dataIndex: 'created_at', key: 'time', width: 120,
      render: (t: string) => dayjs(t).format('YYYY-MM-DD') },
    { title: '操作', key: 'action', width: 180,
      render: (_: any, r: any) => (
        <Space>
          <Popconfirm title="确认审核通过并公开该项目？" description="请先打开详情核对正文、附件及档案信息。" onConfirm={() => handleReview(r, 'approve')} disabled={busy || loading || dataError || r.author_id === user.id} okText="通过并公开" cancelText="取消">
            <Button type="primary" size="small" icon={<CheckOutlined />} disabled={busy || loading || dataError || r.author_id === user.id}>通过</Button>
          </Popconfirm>
          <Button danger size="small" icon={<CloseOutlined />} disabled={busy || loading || dataError || r.author_id === user.id} onClick={() => handleReview(r, 'reject')}>驳回</Button>
          {r.author_id === user.id && <span>需其他评审审核</span>}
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
          aria-label={`修改 ${record.display_name} 的角色`}
          disabled={record.id === user.id || busy || loading || dataError}
        >
          <Select.Option value="user">普通用户</Select.Option>
          <Select.Option value="reviewer">评审员</Select.Option>
          <Select.Option value="admin">管理员</Select.Option>
        </Select>
      ),
    },
    { title: '账号状态', dataIndex: 'is_active', key: 'is_active', render: (active: number) => <Tag color={active ? 'success' : 'default'}>{active ? '启用' : '停用'}</Tag> },
    { title: '账号操作', key: 'account', render: (_: any, record: any) => <Space>
      <Popconfirm title={record.is_active ? '停用账号并撤销所有会话？' : '重新启用该账号？'} onConfirm={() => handleStatusChange(record)} okText="确认" cancelText="取消">
        <Button size="small" danger={!!record.is_active} disabled={record.id === user.id || busy || loading || dataError}>{record.is_active ? '停用' : '启用'}</Button>
      </Popconfirm>
      <Button size="small" disabled={record.id === user.id || busy || loading || dataError} onClick={() => { setResetUser(record); setResetPassword(''); }}>重置密码</Button>
    </Space> },
    { title: '注册时间', dataIndex: 'created_at', key: 'created_at', width: 120,
      render: (t: string) => dayjs(t).format('YYYY-MM-DD') },
  ];

  const allColumns = [
    { title: '标题', dataIndex: 'title', key: 'title', ellipsis: true, render: (title: string, record: any) => <Link to={`/detail/${record.id}`}>{title}</Link> },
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
          pagination={{ pageSize: 15 }} scroll={{ x: 1000 }} style={{ background: '#fff', borderRadius: 8 }} />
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
          <Space wrap style={{ marginBottom: 16 }}>
            <Button icon={<DownloadOutlined />} onClick={handleExport}>导出已公开项目</Button>
            <Button onClick={handleTemplate} disabled={busy}>下载导入模板</Button>
            <Upload accept=".xlsx,.xls" showUploadList={false} beforeUpload={handleImport} disabled={busy}>
              <Button icon={<UploadOutlined />} loading={busy}>选择 Excel 并预览</Button>
            </Upload>
          </Space>
          <p>只读取第一个工作表，每次 1–200 条、文件不超过 5 MB。标题、摘要、详细内容必填；来源填“日常创意”或“创新大赛”，比赛需填写年份；实施状态可填“构想”“试点”“已落地”。原作者请填写在团队成员中，导入后需另一位评审审核。</p>
          <Table columns={allColumns} dataSource={allInnovations} rowKey="id" loading={loading}
            pagination={{ pageSize: 15 }} scroll={{ x: 1000 }} style={{ background: '#fff', borderRadius: 8 }} />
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
            pagination={{ pageSize: 15 }} scroll={{ x: 1000 }} style={{ background: '#fff', borderRadius: 8 }} />
        </div>
      ),
    }] : []),
    ...(user.role === 'admin' ? [{
      key: 'ai',
      label: <span><RobotOutlined /> AI 设置</span>,
      children: (
        <div style={{ maxWidth: 680 }}>
          {aiError && <Alert type="error" message="AI 配置加载失败" action={<Button onClick={loadAIConfig}>重试</Button>} />}
          {aiConfig && (
            <Alert
              style={{ marginBottom: 20, borderRadius: 10 }}
              showIcon
              type={aiConfig.mode === 'real' ? 'success' : aiConfig.mode === 'local' ? 'warning' : 'info'}
              message={aiConfig.mode === 'real' ? '真实 AI 模式' : aiConfig.mode === 'local' ? '本地模板模式' : 'AI 功能未启用'}
              description={
                aiConfig.mode === 'real'
                  ? `已配置模型 ${aiConfig.model}，尚不代表服务可用。用户每次发送内容前需明确同意；调用失败不会回退为模板。`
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
                  <Popconfirm title="确定清除密钥？" description="清除后回退到本地模板模式" onConfirm={handleClearKey} okText="清除" cancelText="取消">
                    <Button type="link" size="small" danger icon={<ClearOutlined />} style={{ padding: 0, marginLeft: 4 }}>清除密钥</Button>
                  </Popconfirm>
                )}
              </div>
            </div>

            <Space>
              <Button type="primary" icon={<CheckOutlined />} onClick={handleSaveAI} loading={aiSaving} disabled={!aiConfig || aiError || aiTesting} style={{ borderRadius: 8 }}>
                保存配置
              </Button>
              <Popconfirm title="向已保存的 AI 接口发送测试请求？" description={`接收地址：${aiConfig?.baseUrl || '未配置'}；模型：${aiConfig?.model || '未配置'}。只发送固定 ping，不发送项目内容；可能产生少量费用。未保存的修改不会用于测试。`} onConfirm={handleTestAI} okText="发送测试" cancelText="取消">
                <Button icon={<ApiOutlined />} loading={aiTesting} disabled={!aiConfig || aiError || aiSaving} style={{ borderRadius: 8 }}>测试连接</Button>
              </Popconfirm>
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
                      {item.related_id && <Link to={`/detail/${item.related_id}`}>查看项目</Link>}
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
      {dataError && <Alert type="error" showIcon message="管理数据加载失败" description="页面可能仍显示上一次数据，请刷新后再操作。" action={<Button onClick={loadData}>重试</Button>} />}
      <Button onClick={loadData} loading={loading} disabled={busy}>刷新数据</Button>
      <Card style={{ borderRadius: 12 }}>
        <Tabs items={tabItems} />
      </Card>

      <Modal title="导入预览" open={!!importPreview} onOk={handleImportConfirm} onCancel={() => { if (!busy) setImportPreview(null); }} confirmLoading={busy} okButtonProps={{ disabled: !importPreview?.valid }} okText="确认导入为待审核" cancelText="取消，不导入" width={800}>
        <Alert type={importPreview?.valid ? 'info' : 'error'} showIcon message={importPreview?.valid ? `已校验 ${importPreview.data.length} 条项目，尚未保存` : '校验未通过，未保存任何项目'} description="导入时会再次检查重复与字段有效性；任一行无效均不导入。修改 Excel 后重新选择文件即可重新预览。" />
        {!!importPreview?.errors.length && <ul>{importPreview.errors.map((error, index) => <li key={index}>第 {error.row} 行 · {error.field}：{error.message}</li>)}</ul>}
        <Table size="small" rowKey={(_, index) => String(index)} dataSource={importPreview?.data || []} columns={['标题', '分类', '来源', '比赛年份', '团队成员'].map(key => ({ title: key, dataIndex: key, render: (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '' }))} pagination={{ pageSize: 5 }} scroll={{ x: 600 }} />
      </Modal>
      <Modal title={`重置 ${resetUser?.display_name || ''} 的密码`} open={!!resetUser} onOk={handleResetPassword} onCancel={() => { if (!busy) { setResetUser(null); setResetPassword(''); } }} confirmLoading={busy} okText="重置并撤销旧会话" cancelText="取消">
        <p>请使用唯一的新密码，通过安全渠道交付；不要把密码发送到项目讨论区。</p>
        <Input.Password aria-label="新的账号密码" autoComplete="new-password" maxLength={72} value={resetPassword} onChange={event => setResetPassword(event.target.value)} />
      </Modal>
      <Modal
        title="驳回原因"
        open={rejectModal.visible}
        onOk={handleRejectConfirm}
        onCancel={() => { if (!busy) { setRejectModal({ visible: false, id: null }); setRejectReason(''); } }}
        confirmLoading={busy}
        okText="确认驳回"
        cancelText="取消"
      >
        <Input.TextArea
          value={rejectReason}
          onChange={e => setRejectReason(e.target.value)}
          aria-label="驳回原因"
          maxLength={2000}
          showCount
          placeholder="请说明需要补充或修改的内容（必填）"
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
