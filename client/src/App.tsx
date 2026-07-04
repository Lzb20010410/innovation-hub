import { Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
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
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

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
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <div className="logo-icon" style={{ fontSize: 48, animation: 'pulse 1.5s infinite' }}>💡</div>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={
        user ? <Navigate to="/" /> : <LoginPage onLogin={handleLogin} />
      } />
      <Route element={<MainLayout user={user} onLogout={handleLogout} />}>
        <Route path="/" element={<HomePage user={user} />} />
        <Route path="/explore" element={<ExplorePage />} />
        <Route path="/detail/:id" element={<DetailPage user={user} />} />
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
  );
}

export default App;
