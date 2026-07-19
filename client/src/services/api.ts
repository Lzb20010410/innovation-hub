import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 || error.response?.status === 403) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export const authAPI = {
  login: (data: { username: string; password: string }) => api.post('/auth/login', data),
  register: (data: any) => api.post('/auth/register', data),
  getPublicConfig: () => api.get('/config/public'),
  getMe: () => api.get('/auth/me'),
  updateProfile: (data: any) => api.put('/auth/profile', data),
  changePassword: (data: any) => api.put('/auth/change-password', data),
};

export const innovationAPI = {
  getList: (params: any) => api.get('/innovations', { params }),
  getHot: () => api.get('/innovations/hot'),
  getStats: () => api.get('/innovations/stats'),
  getMy: (params?: any) => api.get('/innovations/my', { params }),
  getPending: () => api.get('/innovations/pending'),
  getDetail: (id: number) => api.get(`/innovations/${id}`),
  create: (data: any) => api.post('/innovations', data),
  update: (id: number, data: any) => api.put(`/innovations/${id}`, data),
  delete: (id: number) => api.delete(`/innovations/${id}`),
  review: (id: number, data: any) => api.post(`/innovations/${id}/review`, data),
  like: (id: number) => api.post(`/innovations/${id}/like`),
  getLikeStatus: (id: number) => api.get(`/innovations/${id}/like-status`),
  favorite: (id: number) => api.post(`/innovations/${id}/favorite`),
  deleteAttachment: (id: number, attId: number) => api.delete(`/innovations/${id}/attachments/${attId}`),
};

export const uploadAPI = {
  // FormData 由 axios 自动带 boundary，无需手动设 Content-Type
  upload: (formData: FormData) => api.post('/uploads', formData),
  remove: (storedName: string) => api.delete(`/uploads/${storedName}`),
};

export const commentAPI = {
  getList: (innovationId: number) => api.get(`/comments/${innovationId}`),
  create: (innovationId: number, data: any) => api.post(`/comments/${innovationId}`, data),
  delete: (id: number) => api.delete(`/comments/${id}`),
};

export const adminAPI = {
  getUsers: () => api.get('/admin/users'),
  createUser: (data: any) => api.post('/admin/users', data),
  updateUserRole: (id: number, role: string) => api.put(`/admin/users/${id}/role`, { role }),
  getInnovations: (params?: any) => api.get('/admin/innovations', { params }),
  exportExcel: (status?: string) => api.get('/admin/export', { params: { status }, responseType: 'blob' }),
  importExcel: (data: any[]) => api.post('/admin/import', { data }),
  getNotifications: () => api.get('/admin/notifications'),
  markAllRead: () => api.put('/admin/notifications/read'),
  getCategories: () => api.get('/admin/categories'),
  getAIConfig: () => api.get('/admin/ai-config'),
  updateAIConfig: (data: any) => api.put('/admin/ai-config', data),
  testAIConfig: () => api.post('/admin/ai-config/test'),
};

export const aiAPI = {
  suggest: (data: any) => api.post('/ai/suggest', data),
  improve: (data: any) => api.post('/ai/improve', data),
  analyze: (id: number) => api.post(`/ai/analyze/${id}`),
  ask: (question: string) => api.post('/ai/ask', { question }),
};

export default api;
