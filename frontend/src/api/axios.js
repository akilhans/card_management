import axios from 'axios';

const api = axios.create({
  baseURL: 'https://easygoing-cat-production-eeff.up.railway.app/api',
  // baseURL: 'http://localhost:5000/api',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    // Login paytidagi xato sahifani qayta yuklamasin (u Login sahifasida o'zi ko'rsatiladi)
    const isLoginRequest = String(err.config?.url || '').includes('/auth/login');
    if (err.response?.status === 401 && !isLoginRequest) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export default api;
