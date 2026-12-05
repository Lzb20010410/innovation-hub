import { Routes, Route, Navigate, useLocation, useNavigate, type Location } from 'react-router-dom';
import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Alert, Button, Spin, message } from 'antd';
import MainLayout from './components/MainLayout';
import { authAPI } from './services/api';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const HomePage = lazy(() => import('./pages/HomePage'));
const ExplorePage = lazy(() => import('./pages/ExplorePage'));
const DetailPage = lazy(() => import('./pages/DetailPage'));
const SubmitPage = lazy(() => import('./pages/SubmitPage'));
const MyInnovations = lazy(() => import('./pages/MyInnovations'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const FavoritesPage = lazy(() => import('./pages/FavoritesPage'));

export interface User {
  id: number;
  username: string;
  display_name: string;
  email: string;
  department: string;
  role: string;
  avatar?: string;
}

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = location.state as { backgroundLocation?: Location } | null;
  const backgroundLocation = location.pathname.startsWith('/detail/') ? routeState?.backgroundLocation : undefined;
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const [sessionRetry, setSessionRetry] = useState(0);
  const logoutPending = useRef(false);
  const [collectionVersion, setCollectionVersion] = useState(0);
  const handleProjectChange = () => setCollectionVersion(value => value + 1);
  const projectPageProps = { refreshKey: collectionVersion, onProjectChange: handleProjectChange };

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem('token');
    setSessionError(false);
    if (token) {
      setLoading(true);
      authAPI.getMe()
        .then((res) => {
          if (!active || localStorage.getItem('token') !== token) return;
          setUser(res.data);
          localStorage.setItem('user', JSON.stringify(res.data));
        })
        .catch((error) => {
          if (!active || localStorage.getItem('token') !== token) return;
          if (error.response?.status === 401) {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            setUser(null);
          } else {
            setSessionError(true);
          }
        })
        .finally(() => { if (active) setLoading(false); });
    } else {
      setUser(null);
      setLoading(false);
    }
    return () => { active = false; };
  }, [sessionRetry]);

  const handleLogin = (userData: User, token: string) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
  };

  const handleLogout = async (): Promise<boolean> => {
    if (logoutPending.current) return false;
    logoutPending.current = true;
    const token = localStorage.getItem('token');
    try {
      await authAPI.logout();
      if (localStorage.getItem('token') !== token) return false;
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      setUser(null);
      navigate('/', { replace: true });
      return true;
    } catch {
      if (localStorage.getItem('token') === token) {
        message.error('退出登录失败，当前会话仍保留，请检查网络后重试。');
      }
      return false;
    } finally {
      logoutPending.current = false;
    }
  };

  if (loading) {
    return (
      <div className="app-loading" role="status" aria-label="正在加载创新成果库">
        <Spin size="large" />
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="app-loading">
        <Alert
          type="error"
          showIcon
          message="暂时无法验证登录状态"
          description="登录信息已保留。为确保权限准确，验证成功前暂不显示页面，请检查网络后重试。"
          action={<Button onClick={() => setSessionRetry(value => value + 1)}>重试验证</Button>}
        />
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="app-loading" role="status" aria-label="正在加载页面"><Spin /></div>}>
    <Routes location={backgroundLocation || location}>
      <Route path="/login" element={
        user ? <Navigate to="/" /> : <LoginPage onLogin={handleLogin} />
      } />
      <Route element={<MainLayout user={user} onLogout={handleLogout} />}>
        <Route path="/" element={<HomePage user={user} refreshKey={collectionVersion} />} />
        <Route path="/explore" element={<ExplorePage refreshKey={collectionVersion} />} />
        <Route path="/detail/:id" element={<DetailPage user={user} onProjectChange={handleProjectChange} />} />
        <Route path="/submit" element={
          user ? <SubmitPage user={user} {...projectPageProps} /> : <Navigate to="/login" />
        } />
        <Route path="/submit/:id" element={
          user ? <SubmitPage user={user} {...projectPageProps} /> : <Navigate to="/login" />
        } />
        <Route path="/my" element={
          user ? <MyInnovations {...projectPageProps} /> : <Navigate to="/login" />
        } />
        <Route path="/account" element={user ? <AccountPage user={user} onUserChange={updated => {
          setUser(updated); localStorage.setItem('user', JSON.stringify(updated));
        }} onSessionEnd={() => {
          localStorage.removeItem('token'); localStorage.removeItem('user'); setUser(null);
        }} /> : <Navigate to="/login" />} />
        <Route path="/favorites" element={user ? <FavoritesPage refreshKey={collectionVersion} /> : <Navigate to="/login" />} />
        <Route path="/admin" element={
          user?.role === 'admin' || user?.role === 'reviewer'
            ? <AdminPage user={user} onProjectChange={handleProjectChange} />
            : <Navigate to="/" />
        } />
      </Route>
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
    {backgroundLocation && (
      <Routes>
        <Route path="/detail/:id" element={<DetailPage user={user} modal onClose={() => navigate(-1)} onProjectChange={handleProjectChange} />} />
      </Routes>
    )}
    </Suspense>
  );
}

export default App;
