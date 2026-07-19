import { Layout, Button, Dropdown, Badge, Space, Avatar, message } from 'antd';
import {
  BulbOutlined,
  FileTextOutlined,
  SettingOutlined,
  BellOutlined,
  UserOutlined,
  LogoutOutlined,
  EditOutlined,
} from '@ant-design/icons';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { adminAPI } from '../services/api';
import type { User } from '../App';

const { Header, Content } = Layout;

interface Props {
  user: User | null;
  onLogout: () => void;
}

export default function MainLayout({ user, onLogout }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (user) {
      adminAPI.getNotifications().then(res => {
        setUnreadCount(res.data.unread);
      }).catch(() => {});
    }
  }, [user, location.pathname]);

  const handleLogout = () => {
    onLogout();
    message.success('已退出登录');
    navigate('/');
  };

  const userMenuItems = user ? [
    { key: 'profile', icon: <UserOutlined />, label: user.display_name },
    { key: 'my', icon: <FileTextOutlined />, label: '我的投稿' },
    ...(user.role === 'admin' || user.role === 'reviewer'
      ? [{ key: 'admin', icon: <SettingOutlined />, label: '管理后台' }]
      : []),
    { type: 'divider' as const },
    { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', danger: true },
  ] : [];

  const isActive = (path: string) => location.pathname === path;
  const navClass = (path: string) => `${isActive(path) ? 'nav-active' : ''}`;

  const navItems = [
    { path: '/', label: '首页' },
    { path: '/explore', label: '探索' },
    ...(user ? [{ path: '/my', label: '我的投稿' }] : []),
    ...(user?.role === 'admin' || user?.role === 'reviewer' ? [{ path: '/admin', label: '管理后台' }] : []),
  ];

  return (
    <Layout className="app-layout">
      <Header className="app-header">
        <div className="header-logo" onClick={() => navigate('/')}>
          <BulbOutlined className="logo-icon" />
          <h1>创新规划库</h1>
        </div>

        <div className="header-nav">
          {navItems.map(item => (
            <Button
              key={item.path}
              type="text"
              className={navClass(item.path)}
              onClick={() => navigate(item.path)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        <div className="header-right">
          {user ? (
            <Space size={8}>
              <Button
                type="primary"
                icon={<EditOutlined />}
                className="header-submit-btn"
                onClick={() => navigate('/submit')}
              >
                投稿建议
              </Button>
              <Badge count={unreadCount} size="small" className="notification-badge" offset={[-2, 2]}>
                <Button
                  type="text"
                  icon={<BellOutlined style={{ color: 'var(--text-secondary)', fontSize: 18 }} />}
                  onClick={() => navigate('/admin')}
                  style={{ width: 36, height: 36 }}
                />
              </Badge>
              <Dropdown
                menu={{
                  items: userMenuItems,
                  onClick: ({ key }) => {
                    if (key === 'logout') handleLogout();
                    else if (key === 'my') navigate('/my');
                    else if (key === 'admin') navigate('/admin');
                  },
                }}
                placement="bottomRight"
              >
                <Avatar
                  style={{ background: 'var(--gradient-primary)', cursor: 'pointer', fontSize: 14, fontWeight: 600 }}
                >
                  {user.display_name?.charAt(user.display_name.length - 1) || 'U'}
                </Avatar>
              </Dropdown>
            </Space>
          ) : (
            <Button
              type="primary"
              onClick={() => navigate('/login')}
              style={{ borderRadius: 10, fontWeight: 600, height: 36 }}
            >
              登录
            </Button>
          )}
        </div>
      </Header>

      <Content style={{ minHeight: 'calc(100vh - 60px)' }}>
        <Outlet />
      </Content>
    </Layout>
  );
}
