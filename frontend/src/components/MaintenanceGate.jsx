import React, { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import api from '@/utils/api';
import { isSuperAdmin } from '@/utils/auth';

// Shows a full-page maintenance screen to everyone except the super admin.
// /login stays reachable so the super admin can sign in.
const MaintenanceGate = ({ children }) => {
  const location = useLocation();
  const [state, setState] = useState({ enabled: false, message: '' });

  useEffect(() => {
    let cancelled = false;
    const check = () => {
      api.get('/maintenance/status')
        .then(res => { if (!cancelled) setState(res.data || { enabled: false }); })
        .catch(() => {});
    };
    const onBlocked = (e) => setState({ enabled: true, message: e.detail?.message || '' });

    check();
    const timer = setInterval(check, 60000);
    window.addEventListener('maintenance', onBlocked);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('maintenance', onBlocked);
    };
  }, []);

  if (!state.enabled || isSuperAdmin() || location.pathname === '/login') {
    return children;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-black px-4">
      <div className="max-w-md w-full text-center bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-800 rounded-[32px] p-10 shadow-xl">
        <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-red-600 flex items-center justify-center">
          <Wrench className="w-8 h-8 text-white" />
        </div>
        <h1 className="text-2xl font-black uppercase tracking-tighter text-neutral-900 dark:text-white mb-3">Under Maintenance</h1>
        <p className="text-neutral-500 dark:text-neutral-400 leading-relaxed">{state.message}</p>
        <Link to="/login" className="inline-block mt-8 text-[10px] font-black uppercase tracking-widest text-neutral-400 hover:text-neutral-900 dark:hover:text-white">
          Admin Login
        </Link>
      </div>
    </div>
  );
};

export default MaintenanceGate;
