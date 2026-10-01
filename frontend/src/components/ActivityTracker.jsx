import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../utils/api';
import { isAuthenticated } from '../utils/auth';

const HEARTBEAT_MS = 60 * 1000;

// Tells the backend the user is still here (and on which page) so admins can see who is online.
const ActivityTracker = () => {
  const location = useLocation();
  const pathRef = useRef(location.pathname);

  const beat = () => {
    if (!isAuthenticated() || document.visibilityState !== 'visible') return;
    api.post('/activity/heartbeat', { path: pathRef.current }).catch(() => {});
  };

  useEffect(() => {
    pathRef.current = location.pathname;
    beat();
  }, [location.pathname]);

  useEffect(() => {
    const timer = setInterval(beat, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
    };
  }, []);

  return null;
};

export default ActivityTracker;
