import { Alert, Button, Card, Form, Input, message, Space } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authAPI } from '../services/api';
import type { User } from '../App';

interface Props {
  user: User;
  onUserChange: (user: User) => void;
  onSessionEnd: () => void;
}

export default function AccountPage({ user, onUserChange, onSessionEnd }: Props) {
  const [profileForm] = Form.useForm();
  const [passwordForm] = Form.useForm();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const alive = useRef(true);
  const navigate = useNavigate();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const save = async (kind: 'profile' | 'password', values: any) => {
    if (lock.current) return;
    lock.current = true; setBusy(kind); setError('');
    const token = localStorage.getItem('token');
    try {
      if (kind === 'profile') {
        const res = await authAPI.updateProfile(values);
        if (!alive.current || localStorage.getItem('token') !== token) return;
        onUserChange(res.data);
        profileForm.setFieldsValue(res.data);
        message.success('个人资料已更新');
      } else {
        await authAPI.changePassword({ old_password: values.old_password, new_password: values.new_password });
        if (!alive.current || localStorage.getItem('token') !== token) return;
        passwordForm.resetFields();
        onSessionEnd();
        message.success('密码已修改，所有旧会话已失效，请重新登录');
        navigate('/login', { replace: true });
      }
    } catch (err: any) {
      if (alive.current && localStorage.getItem('token') === token) setError(err.response?.data?.error || '保存失败，请检查网络后重试，当前填写内容已保留');
    } finally {
      lock.current = false;
      if (alive.current) setBusy('');
    }
  };
  return <div className="page-container">
    <h1 className="section-title">个人资料与安全</h1>
    <Space direction="vertical" size="large" style={{ width: '100%', maxWidth: 680 }}>
      {error && <Alert type="error" showIcon message={error} />}
      <Card title="个人资料">
        <p>登录账号：{user.username} · 角色：{({ admin: '管理员', reviewer: '评审员', user: '成员' } as Record<string, string>)[user.role]}</p>
        <Form form={profileForm} layout="vertical" initialValues={{ display_name: user.display_name, email: user.email || '', department: user.department || '' }} onFinish={values => save('profile', values)} disabled={!!busy}>
          <Form.Item name="display_name" label="显示名称" rules={[{ required: true, whitespace: true }, { max: 100 }]}><Input maxLength={100} autoComplete="name" /></Form.Item>
          <Form.Item name="email" label="邮箱（选填）" rules={[{ type: 'email' }, { max: 254 }]}><Input maxLength={254} autoComplete="email" /></Form.Item>
          <Form.Item name="department" label="部门（选填）" rules={[{ max: 100 }]}><Input maxLength={100} /></Form.Item>
          <Button htmlType="submit" type="primary" loading={busy === 'profile'}>保存资料</Button>
        </Form>
      </Card>
      <Card title="修改密码">
        <p>修改成功后会撤销所有设备上的旧会话。密码长度以服务器策略为准，最多 72 个 UTF-8 字节。</p>
        <Form form={passwordForm} layout="vertical" onFinish={values => save('password', values)} disabled={!!busy}>
          <Form.Item name="old_password" label="当前密码" rules={[{ required: true }]}><Input.Password autoComplete="current-password" maxLength={72} /></Form.Item>
          <Form.Item name="new_password" label="新密码" rules={[{ required: true }, { min: 8, message: '至少 8 位，建议使用长且唯一的密码' }, { validator: (_, value) => !value || new TextEncoder().encode(value).length <= 72 ? Promise.resolve() : Promise.reject(new Error('最多 72 个 UTF-8 字节')) }]}><Input.Password autoComplete="new-password" maxLength={72} /></Form.Item>
          <Form.Item name="confirm_password" label="确认新密码" dependencies={['new_password']} rules={[{ required: true }, ({ getFieldValue }) => ({ validator: (_, value) => value === getFieldValue('new_password') ? Promise.resolve() : Promise.reject(new Error('两次密码不一致')) })]}><Input.Password autoComplete="new-password" maxLength={72} /></Form.Item>
          <Button htmlType="submit" type="primary" loading={busy === 'password'}>修改密码并重新登录</Button>
        </Form>
      </Card>
    </Space>
  </div>;
}
