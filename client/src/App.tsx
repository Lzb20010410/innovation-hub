import { Routes, Route, Navigate, useLocation, useNavigate, type Location } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { Spin } from 'antd';
import MainLayout from './components/MainLayout';
import LoginPage from './pages/LoginPage';
import HomePage from './pages/HomePage';
import ExplorePage from './pages/ExplorePage';
import DetailPage from './pages/DetailPage';
import SubmitPage from './pages/SubmitPage';
import MyInnovations from './pages/MyInnovations';
import AdminPage from './pages/AdminPage';
import { authAPI } from './services/api';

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
  const [collectionVersion, setCollectionVersion] = useState(0);
  const handleProjectChange = () => setCollectionVersion(value => value + 1);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      authAPI.getMe()
        .then((res) => setUser(res.data))
        .catch(() => {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const handleLogin = (userData: User, token: string) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };

  if (loading) {
    return (
      <div className="app-loading" role="status" aria-label="正在加载创新成果库">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <>
    <Routes location={backgroundLocation || location}>
      <Route path="/login" element={
        user ? <Navigate to="/" /> : <LoginPage onLogin={handleLogin} />
      } />
      <Route element={<MainLayout user={user} onLogout={handleLogout} />}>
        <Route path="/" element={<HomePage user={user} refreshKey={collectionVersion} />} />
        <Route path="/explore" element={<ExplorePage refreshKey={collectionVersion} />} />
        <Route path="/detail/:id" element={<DetailPage user={user} onProjectChange={handleProjectChange} />} />
        <Route path="/submit" element={
          user ? <SubmitPage user={user} /> : <Navigate to="/login" />
        } />
        <Route path="/my" element={
          user ? <MyInnovations /> : <Navigate to="/login" />
        } />
        <Route path="/admin" element={
          user?.role === 'admin' || user?.role === 'reviewer'
            ? <AdminPage user={user} />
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
    </>
  );
}

export default App;
