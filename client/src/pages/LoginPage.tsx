import { Form, Input, Button, message, Tabs } from 'antd';
import { UserOutlined, LockOutlined, MailOutlined, TeamOutlined, IdcardOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { authAPI } from '../services/api';
import type { User } from '../App';

interface Props {
  onLogin: (user: User, token: string) => void;
}

export default function LoginPage({ onLogin }: Props) {
  const [loading, setLoading] = useState(false);
  const [allowRegistration, setAllowRegistration] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    authAPI.getPublicConfig()
      .then(res => setAllowRegistration(res.data.allowRegistration))
      .catch(() => {});
  }, []);

  const handleLogin = async (values: any) => {
    setLoading(true);
    try {
      const res = await authAPI.login(values);
      onLogin(res.data.user, res.data.token);
      message.success(`欢迎回来，${res.data.user.display_name}！`);
      navigate('/');
    } catch (err: any) {
      message.error(err.response?.data?.error || '登录失败');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (values: any) => {
    setLoading(true);
    try {
      const res = await authAPI.register(values);
      onLogin(res.data.user, res.data.token);
      message.success('注册成功！');
      navigate('/');
    } catch (err: any) {
      message.error(err.response?.data?.error || '注册失败');
    } finally {
      setLoading(false);
    }
  };

  const loginForm = (
    <Form onFinish={handleLogin} size="large" autoComplete="off">
      <Form.Item name="username" rules={[{ required: true, message: '请输入用户名' }]}>
        <Input prefix={<UserOutlined style={{ color: '#94a3b8' }} />} placeholder="用户名" style={{ borderRadius: 10, height: 44 }} />
      </Form.Item>
      <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
        <Input.Password prefix={<LockOutlined style={{ color: '#94a3b8' }} />} placeholder="密码" style={{ borderRadius: 10, height: 44 }} />
      </Form.Item>
      <Form.Item>
        <Button type="primary" htmlType="submit" loading={loading} block
          style={{ height: 44, borderRadius: 10, fontWeight: 600, fontSize: 15 }}>
          登 录
        </Button>
      </Form.Item>
      {!allowRegistration && (
        <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 12 }}>
          账号由管理员统一创建，如需开通请联系 IT 部门
        </div>
      )}
    </Form>
  );

  const registerForm = (
    <Form onFinish={handleRegister} size="large" autoComplete="off">
      <Form.Item name="username" rules={[{ required: true, message: '请输入用户名' }]}>
        <Input prefix={<UserOutlined style={{ color: '#94a3b8' }} />} placeholder="用户名" style={{ borderRadius: 10, height: 44 }} />
      </Form.Item>
      <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }, { min: 8, message: '密码至少8位' }]}>
        <Input.Password prefix={<LockOutlined style={{ color: '#94a3b8' }} />} placeholder="密码（至少8位）" style={{ borderRadius: 10, height: 44 }} />
      </Form.Item>
      <Form.Item name="display_name" rules={[{ required: true, message: '请输入姓名' }]}>
        <Input prefix={<IdcardOutlined style={{ color: '#94a3b8' }} />} placeholder="姓名" style={{ borderRadius: 10, height: 44 }} />
      </Form.Item>
      <Form.Item name="email">
        <Input prefix={<MailOutlined style={{ color: '#94a3b8' }} />} placeholder="邮箱（选填）" style={{ borderRadius: 10, height: 44 }} />
      </Form.Item>
      <Form.Item name="department">
        <Input prefix={<TeamOutlined style={{ color: '#94a3b8' }} />} placeholder="部门（选填）" style={{ borderRadius: 10, height: 44 }} />
      </Form.Item>
      <Form.Item>
        <Button type="primary" htmlType="submit" loading={loading} block
          style={{ height: 44, borderRadius: 10, fontWeight: 600, fontSize: 15 }}>
          注 册
        </Button>
      </Form.Item>
    </Form>
  );

  return (
    <div className="login-container">
      <div className="login-box">
        <div className="login-brand">
          <svg viewBox="0 0 36 40" fill="none" aria-hidden="true">
            <path d="m3 8 15-6 15 6v24l-15 6-15-6V8Z" stroke="currentColor" strokeWidth="1.4" />
            <path d="m3 8 15 6 15-6M18 14v24M10 5v25l15 6" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </div>
        <h1>创新成果库</h1>
        <p className="login-subtitle">登录后录入成果、参与讨论与交流</p>

        {allowRegistration ? (
          <Tabs centered items={[
            { key: 'login', label: '登录', children: loginForm },
            { key: 'register', label: '注册', children: registerForm },
          ]} />
        ) : loginForm}
      </div>
    </div>
  );
}
