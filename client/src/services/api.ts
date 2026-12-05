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
    const token = localStorage.getItem('token');
    const headers = error.config?.headers;
    const authorization = headers?.get?.('Authorization') ?? headers?.Authorization ?? headers?.authorization;
    if (error.response?.status === 401 && token && authorization === `Bearer ${token}`) {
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
  logout: () => api.post('/auth/logout'),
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
  getFavoriteStatus: (id: number) => api.get(`/innovations/${id}/favorite-status`),
  getFavorites: () => api.get('/innovations/favorites'),
  deleteAttachment: (id: number, attId: number, revision: number) => api.delete(`/innovations/${id}/attachments/${attId}`, { data: { revision } }),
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
  updateUserStatus: (id: number, is_active: boolean) => api.put(`/admin/users/${id}/status`, { is_active }),
  getInnovations: (params?: any) => api.get('/admin/innovations', { params }),
  exportExcel: (status?: string) => api.get('/admin/export', { params: { status }, responseType: 'blob' }),
  importExcel: (data: any[], mode: 'preview' | 'confirm') => api.post('/admin/import', { data, [mode]: true }),
  resetUserPassword: (id: number, password: string) => api.put(`/admin/users/${id}/password`, { password }),
  getNotifications: () => api.get('/admin/notifications'),
  markAllRead: () => api.put('/admin/notifications/read'),
  getCategories: () => api.get('/admin/categories'),
  getAIConfig: () => api.get('/admin/ai-config'),
  updateAIConfig: (data: any) => api.put('/admin/ai-config', data),
  testAIConfig: () => api.post('/admin/ai-config/test'),
};

export interface AIStatus {
  enabled: boolean;
  mode: 'disabled' | 'real' | 'local';
  endpoint: string | null;
  model: string;
  configuration: string | null;
}

export interface AIConsent {
  allowExternal: boolean;
  configuration?: string;
}

export const aiAPI = {
  getStatus: () => api.get<AIStatus>('/ai/status'),
  suggest: (data: any) => api.post('/ai/suggest', data),
  improve: (data: any) => api.post('/ai/improve', data),
  analyze: (id: number, consent: AIConsent = { allowExternal: false }) => api.post(`/ai/analyze/${id}`, consent),
  ask: (question: string, consent: AIConsent = { allowExternal: false }) => api.post('/ai/ask', { question, ...consent }),
};

export default api;
