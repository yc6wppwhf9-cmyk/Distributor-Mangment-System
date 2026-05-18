export const getToken = () => {
  return localStorage.getItem('token');
};

export const setToken = (token) => {
  localStorage.setItem('token', token);
};

export const removeToken = () => {
  localStorage.removeItem('token');
};

export const getUser = () => {
  const user = localStorage.getItem('user');
  return user ? JSON.parse(user) : null;
};

export const setUser = (user) => {
  localStorage.setItem('user', JSON.stringify(user));
};

export const removeUser = () => {
  localStorage.removeItem('user');
};

export const logout = async () => {
  const token = getToken();
  if (token) {
    const base = process.env.REACT_APP_BACKEND_URL ||
      `${window.location.protocol}//${window.location.hostname}:8000`;
    try {
      await fetch(`${base}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (_) {
      // best-effort — always clear local state
    }
  }
  removeToken();
  removeUser();
  window.location.href = '/login';
};

export const isAuthenticated = () => {
  return !!getToken();
};

export const isAdmin = () => {
  const user = getUser();
  return user && (user.role === 'admin' || user.role === 'super_admin');
};

export const isSuperAdmin = () => {
  const user = getUser();
  return user && user.role === 'super_admin';
};

export const isWarehouse = () => {
  const user = getUser();
  return user && user.role === 'warehouse';
};

export const isSales = () => {
  const user = getUser();
  return user && user.role === 'sales';
};

export const isManagement = () => {
  const user = getUser();
  return user && user.role === 'management';
};