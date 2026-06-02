import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { KeyRound, CheckCircle, XCircle } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const ResetPassword = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const token = searchParams.get('token');

  const [passwords, setPasswords] = useState({ new: '', confirm: '' });
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [tokenError, setTokenError] = useState(!token);

  useEffect(() => {
    if (!token) setTokenError(true);
  }, [token]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (passwords.new !== passwords.confirm) {
      return toast.error('Passwords do not match.');
    }
    if (passwords.new.length < 8) {
      return toast.error('Password must be at least 8 characters.');
    }

    setLoading(true);
    try {
      await api.post('/auth/reset-password', {
        token,
        new_password: passwords.new,
      });
      setDone(true);
    } catch (error) {
      const detail = error.response?.data?.detail;
      if (detail?.toLowerCase().includes('expired')) {
        setTokenError(true);
      }
      toast.error(detail || 'Failed to reset password. The link may have expired.');
    } finally {
      setLoading(false);
    }
  };

  if (tokenError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50 dark:bg-neutral-950 px-4">
        <div className="max-w-md w-full bg-white dark:bg-neutral-900 rounded-2xl p-8 shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:border dark:border-neutral-800 text-center">
          <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <XCircle className="w-8 h-8 text-red-500" />
          </div>
          <h2 className="text-2xl font-bold text-neutral-900 dark:text-white mb-2">Link Invalid or Expired</h2>
          <p className="text-neutral-500 dark:text-neutral-400 text-sm mb-6">
            This password reset link is no longer valid. Links expire after 30 minutes.
          </p>
          <Button
            className="w-full h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold"
            onClick={() => navigate('/login')}
          >
            Back to Login
          </Button>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50 dark:bg-neutral-950 px-4">
        <div className="max-w-md w-full bg-white dark:bg-neutral-900 rounded-2xl p-8 shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:border dark:border-neutral-800 text-center">
          <div className="w-16 h-16 bg-green-50 dark:bg-green-900/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle className="w-8 h-8 text-green-500" />
          </div>
          <h2 className="text-2xl font-bold text-neutral-900 dark:text-white mb-2">Password Updated</h2>
          <p className="text-neutral-500 dark:text-neutral-400 text-sm mb-6">
            Your password has been reset successfully. You can now log in with your new password.
          </p>
          <Button
            className="w-full h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold"
            onClick={() => navigate('/login')}
          >
            Go to Login
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50 dark:bg-neutral-950 px-4">
      <div className="max-w-md w-full">
        <div className="bg-white dark:bg-neutral-900 rounded-2xl p-8 shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:border dark:border-neutral-800">
          <div className="text-center mb-6">
            <img src="/Priority Logo.V2.png" alt="Priority Bags" className="h-16 w-auto mx-auto mb-4 object-contain" />
            <div className="w-12 h-12 bg-neutral-100 dark:bg-neutral-800 rounded-full flex items-center justify-center mx-auto mb-3">
              <KeyRound className="w-6 h-6 text-neutral-700 dark:text-neutral-300" />
            </div>
            <h2 className="text-2xl font-bold text-neutral-900 dark:text-white">Set New Password</h2>
            <p className="text-neutral-500 dark:text-neutral-400 text-sm mt-1">
              Choose a strong password for your account.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="new-password" className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                New Password
              </Label>
              <Input
                id="new-password"
                type="password"
                value={passwords.new}
                onChange={(e) => setPasswords((p) => ({ ...p, new: e.target.value }))}
                placeholder="Minimum 8 characters"
                required
                className="h-12 px-4 rounded-xl border-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-password" className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                Confirm Password
              </Label>
              <Input
                id="confirm-password"
                type="password"
                value={passwords.confirm}
                onChange={(e) => setPasswords((p) => ({ ...p, confirm: e.target.value }))}
                placeholder="Repeat new password"
                required
                className="h-12 px-4 rounded-xl border-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
              />
            </div>

            {passwords.confirm && passwords.new !== passwords.confirm && (
              <p className="text-xs text-red-500 font-medium">Passwords do not match.</p>
            )}

            <Button
              type="submit"
              disabled={loading || !passwords.new || passwords.new !== passwords.confirm}
              className="w-full h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold text-base hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all shadow-lg mt-2"
            >
              {loading ? 'Updating…' : 'Reset Password'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;
