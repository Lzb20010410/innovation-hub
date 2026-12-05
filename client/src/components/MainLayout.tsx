import { Layout, Button, Dropdown, Badge, Avatar, Drawer, Empty, Spin, Alert, message } from 'antd';
import { FileTextOutlined, SettingOutlined, BellOutlined, UserOutlined, LogoutOutlined, EditOutlined } from '@ant-design/icons';
import { Outlet, Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import dayjs from 'dayjs';
import { adminAPI } from '../services/api';
import type { User } from '../App';

const { Header, Content } = Layout;

interface Props {
  user: User | null;
  onLogout: () => Promise<boolean>;
}

interface Notification {
  id: number;
  title: string;
  content: string | null;
  related_id: number | null;
  is_read: number;
  created_at: string;
}

export default function MainLayout({ user, onLogout }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const [notificationRetry, setNotificationRetry] = useState(0);

  useEffect(() => {
    let active = true;
    if (!user) {
      setUnreadCount(0);
      setNotifications([]);
      setNotificationOpen(false);
      return;
    }
    setNotificationLoading(true);
    setNotificationError(false);
    adminAPI.getNotifications().then(res => {
      if (!active) return;
      setUnreadCount(res.data.unread);
      setNotifications(res.data.notifications);
    }).catch(() => {
      if (active) setNotificationError(true);
    }).finally(() => {
      if (active) setNotificationLoading(false);
    });
    return () => { active = false; };
  }, [user, location.pathname, notificationOpen, notificationRetry]);

  const handleLogout = async () => {
    if (await onLogout()) message.success('已退出登录');
  };

  const markAllRead = async () => {
    setMarkingRead(true);
    try {
      await adminAPI.markAllRead();
      setNotifications(items => items.map(item => ({ ...item, is_read: 1 })));
      setUnreadCount(0);
    } catch {
      message.error('标记失败，请重试');
    } finally {
      setMarkingRead(false);
    }
  };

  const userMenuItems = user ? [
    { key: 'account', icon: <UserOutlined />, label: '个人资料与安全' },
    { key: 'favorites', icon: <FileTextOutlined />, label: '我的收藏' },
    { key: 'my', icon: <FileTextOutlined />, label: '我的投稿' },
    { key: 'submit', icon: <EditOutlined />, label: '录入成果' },
    ...(user.role === 'admin' || user.role === 'reviewer'
      ? [{ key: 'admin', icon: <SettingOutlined />, label: '管理后台' }]
      : []),
    { type: 'divider' as const },
    { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', danger: true },
  ] : [];

  const navItems = [
    { path: '/', label: '成果总览' },
    { path: '/explore', label: '成果目录' },
    ...(user ? [{ path: '/my', label: '我的投稿' }] : []),
    ...(user?.role === 'admin' || user?.role === 'reviewer' ? [{ path: '/admin', label: '管理后台' }] : []),
  ];

  return (
    <Layout className="app-layout">
      <a href="#main-content" className="skip-to-content">跳转到主要内容</a>
      <Header className="app-header">
        <Link className="header-logo" to="/" aria-label="创新成果库首页">
          <svg className="logo-icon" viewBox="0 0 36 40" fill="none" aria-hidden="true">
            <path d="m3 8 15-6 15 6v24l-15 6-15-6V8Z" stroke="currentColor" strokeWidth="1.4" />
            <path d="m3 8 15 6 15-6M18 14v24M10 5v25l15 6" stroke="currentColor" strokeWidth="1.2" />
          </svg>
          <span><strong>创新成果库</strong><small>INNOVATION HUB</small></span>
        </Link>
        <nav className="header-nav" aria-label="主导航">
          {navItems.map(item => (
            <NavLink key={item.path} to={item.path} end={item.path === '/'} className={({ isActive }) => isActive ? 'nav-active' : ''}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="header-right">
          {user ? (
            <>
              <Button type="primary" icon={<EditOutlined />} className="header-submit-btn" onClick={() => navigate('/submit')}>录入成果</Button>
              <Badge count={unreadCount} size="small" className="notification-badge" offset={[-3, 5]}>
                <Button type="text" icon={<BellOutlined />} aria-label={`通知${unreadCount ? `，${unreadCount} 条未读` : ''}`} onClick={() => setNotificationOpen(true)} />
              </Badge>
              <Dropdown trigger={['click']} menu={{
                items: userMenuItems,
                onClick: ({ key }) => {
                  if (key === 'logout') return handleLogout();
                  else if (key === 'account') navigate('/account');
                  else if (key === 'favorites') navigate('/favorites');
                  else if (key === 'my') navigate('/my');
                  else if (key === 'admin') navigate('/admin');
                  else if (key === 'submit') navigate('/submit');
                },
              }} placement="bottomRight">
                <Button type="text" className="header-account" aria-label={`${user.display_name}的账户菜单`}>
                  <Avatar>{user.display_name?.charAt(0) || 'U'}</Avatar>
                </Button>
              </Dropdown>
            </>
          ) : <Button type="primary" onClick={() => navigate('/login')}>登录</Button>}
        </div>
      </Header>
      <Content id="main-content" className="app-content" tabIndex={-1}>
        <Outlet />
      </Content>
      <Drawer title="我的通知" open={notificationOpen} onClose={() => setNotificationOpen(false)} width={420}
        extra={<Button type="link" onClick={markAllRead} loading={markingRead} disabled={!unreadCount || notificationLoading || notificationError}>全部已读</Button>}>
        {notificationLoading ? <Spin aria-label="正在加载通知" /> : notificationError ? (
          <Alert type="error" showIcon message="通知加载失败" action={<Button onClick={() => setNotificationRetry(value => value + 1)}>重试</Button>} />
        ) : notifications.length ? (
          <ul className="notification-list">
            {notifications.map(item => (
              <li key={item.id} className={item.is_read ? '' : 'notification-unread'}>
                <h3>{item.title}{!item.is_read && <span className="sr-only">（未读）</span>}</h3>
                <p>{item.content}</p>
                <time dateTime={item.created_at}>{dayjs(item.created_at).format('YYYY-MM-DD HH:mm')}</time>
                {item.related_id && <Link to={`/detail/${item.related_id}`} onClick={() => setNotificationOpen(false)}>查看项目</Link>}
              </li>
            ))}
          </ul>
        ) : <Empty description="暂无通知" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
      </Drawer>
    </Layout>
  );
}
