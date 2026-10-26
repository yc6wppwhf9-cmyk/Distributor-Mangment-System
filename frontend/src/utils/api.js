import axios from 'axios';
import { getToken, logout } from './auth';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL ||
  (`${window.location.protocol}//${window.location.hostname}:8000`);
const API_URL = BACKEND_URL;

const getImgUrl = (path, width = 800) => {
  if (!path) return 'https://via.placeholder.com/600?text=No+Image';
  if (path.startsWith('http')) {
    // If it's a Cloudinary URL, inject optimization parameters
    if (path.includes('cloudinary.com')) {
      // Avoid doubling up on parameters if they're already there
      if (path.includes('/upload/')) {
        return path.replace('/upload/', `/upload/f_auto,q_auto,w_${width}/`);
      }
    }
    return path;
  }
  return `${BACKEND_URL}${path.startsWith('/') ? '' : '/'}${path}`;
};

const api = axios.create({
  baseURL: BACKEND_URL,
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // If we get a 401 on login, don't logout/redirect, just let the component handle the error message
    const isLoginRequest = error.config?.url?.includes('/auth/login');
    if (error.response?.status === 503 && error.response.data?.maintenance) {
      window.dispatchEvent(new CustomEvent('maintenance', { detail: { message: error.response.data.detail } }));
    }
    if (error.response && error.response.status === 401 && !isLoginRequest) {
      logout();
    }
    return Promise.reject(error);
  }
);

export { BACKEND_URL, getImgUrl };
export default api;
