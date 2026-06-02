import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import api from '@/utils/api';
import { setToken, setUser } from '../utils/auth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Mail, ArrowLeft } from 'lucide-react';

const Login = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showFirstLogin, setShowFirstLogin] = useState(false);
  const [tempToken, setTempToken] = useState(null);
  const [tempUser, setTempUser] = useState(null);
  const [newPassword, setNewPassword] = useState({ new: '', confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);

  const navigate = useNavigate();

  const handleInitialLogin = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const response = await api.post('/auth/login', { name: username, password });
      const { access_token, user } = response.data;

      if (user.is_first_login) {
        setTempToken(access_token);
        setTempUser(user);
        setShowFirstLogin(true);
        toast.info('Please change your password on first login');
      } else {
        finalizeLogin(access_token, user);
      }
    } catch (error) {
      console.error("Login Error:", error);
      const detail = error.response?.data?.detail;
      if (typeof detail === 'string') {
        toast.error(detail);
      } else if (Array.isArray(detail)) {
        toast.error(detail[0]?.msg || 'Authentication failed');
      } else {
        toast.error('Unable to connect to server. Please check your credentials.');
      }
    } finally {
      setLoading(false);
    }
  };

  const finalizeLogin = (token, user) => {
    setToken(token);
    setUser(user);
    toast.success('Login successful!');

    if (user.role === 'admin' || user.role === 'super_admin') {
      navigate('/admin');
    } else if (user.role === 'warehouse') {
      navigate('/warehouse');
    } else if (user.role === 'sales') {
      navigate('/sales');
    } else if (user.role === 'management') {
      navigate('/management');
    } else {
      navigate('/');
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setForgotLoading(true);
    try {
      await api.post('/auth/forgot-password', { identifier: forgotIdentifier });
      setForgotSent(true);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Something went wrong. Please try again.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleFirstPasswordChange = async (e) => {
    e.preventDefault();
    if (newPassword.new !== newPassword.confirm) {
      return toast.error("Passwords do not match");
    }
    if (newPassword.new.length < 6) {
      return toast.error("Password must be at least 6 characters");
    }

    setLoading(true);
    try {
      // Use the temp token for this request
      await api.post('/auth/change-password',
        { old_password: password, new_password: newPassword.new },
        { headers: { Authorization: `Bearer ${tempToken}` } }
      );

      toast.success('Password updated! Logging you in...');
      const updatedUser = { ...tempUser, is_first_login: false };
      finalizeLogin(tempToken, updatedUser);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to update password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50 dark:bg-neutral-950 px-4">
      <div className="max-w-md w-full">
        <div className="bg-white dark:bg-neutral-900 rounded-2xl p-8 shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-none dark:border dark:border-neutral-800">
          <div className="text-center mb-6">
            <img src="/Priority Logo.V2.png" alt="Priority Bags" className="h-24 w-auto mx-auto mb-2 object-contain" />
            <p className="text-neutral-500 dark:text-neutral-400 font-bold uppercase tracking-widest text-xs">Distributor Portal</p>
          </div>

          <form onSubmit={handleInitialLogin} className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="username" className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Username</Label>
              <Input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username or email"
                required
                className="h-12 px-4 rounded-xl border-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white focus:border-neutral-900 dark:focus:border-white focus:ring-neutral-900 dark:focus:ring-white transition-all"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Password</Label>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-xs font-semibold text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="h-12 px-4 pr-10 rounded-xl border-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white focus:border-neutral-900 dark:focus:border-white focus:ring-neutral-900 dark:focus:ring-white transition-all"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => { setShowForgotPassword(true); setForgotSent(false); setForgotIdentifier(''); }}
                  className="text-xs font-bold text-red-600 hover:text-red-700 dark:text-red-400 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="w-full h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold text-lg hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all shadow-lg active:scale-[0.98]"
            >
              {loading ? 'Logging in...' : 'Sign In'}
            </Button>
          </form>

          <p className="mt-8 text-center text-xs text-neutral-400 dark:text-neutral-600 font-bold uppercase tracking-widest">
            Authorized Personnel Only
          </p>
        </div>
      </div>

      {/* Forgot Password Dialog */}
      <Dialog open={showForgotPassword} onOpenChange={(open) => { if (!forgotLoading) setShowForgotPassword(open); }}>
        <DialogContent className="sm:max-w-[425px] rounded-3xl p-8 bg-white dark:bg-neutral-900 dark:border-neutral-800">
          <DialogHeader className="mb-6">
            <div className="bg-blue-50 dark:bg-blue-900/20 w-12 h-12 rounded-full flex items-center justify-center mb-4 text-blue-600 dark:text-blue-400">
              <Mail className="h-6 w-6" />
            </div>
            <DialogTitle className="text-2xl font-bold text-neutral-900 dark:text-white">
              {forgotSent ? 'Check your email' : 'Reset Password'}
            </DialogTitle>
            <DialogDescription className="text-neutral-500 dark:text-neutral-400">
              {forgotSent
                ? 'If an account exists for that username or email, we\'ve sent a reset link. Check your inbox (and spam folder).'
                : 'Enter your username or email address and we\'ll send you a reset link.'}
            </DialogDescription>
          </DialogHeader>

          {forgotSent ? (
            <Button
              className="w-full h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all"
              onClick={() => setShowForgotPassword(false)}
            >
              Back to Login
            </Button>
          ) : (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="forgot-identifier" className="text-neutral-700 dark:text-neutral-300">Username or Email</Label>
                <Input
                  id="forgot-identifier"
                  type="text"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  required
                  placeholder="Enter your username or email"
                  className="h-11 rounded-xl bg-white dark:bg-neutral-800 dark:border-neutral-700 dark:text-white"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 h-12 rounded-xl font-bold border-2 dark:border-neutral-700 dark:text-neutral-100"
                  onClick={() => setShowForgotPassword(false)}
                  disabled={forgotLoading}
                >
                  <ArrowLeft className="w-4 h-4 mr-2" /> Back
                </Button>
                <Button
                  type="submit"
                  className="flex-1 h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all"
                  disabled={forgotLoading || !forgotIdentifier.trim()}
                >
                  {forgotLoading ? 'Sending…' : 'Send Link'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showFirstLogin} onOpenChange={() => { }}>
        <DialogContent className="sm:max-w-[425px] rounded-3xl p-8 bg-white dark:bg-neutral-900 dark:border-neutral-800">
          <DialogHeader className="mb-6">
            <div className="bg-orange-100 dark:bg-orange-900/20 w-12 h-12 rounded-full flex items-center justify-center mb-4 text-orange-600 dark:text-orange-400">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m0 0v2m0-2h2m-2 0H10m3.332-4.706c.935.176 1.668.967 1.668 1.957 0 1.105-.895 2-2 2s-2-.895-2-2c0-.99.733-1.781 1.668-1.957m1.664-4.626c.935.176 1.668.967 1.668 1.957 0 1.105-.895 2-2 2s-2-.895-2-2c0-.99.733-1.781 1.668-1.957" />
              </svg>
            </div>
            <DialogTitle className="text-2xl font-bold text-neutral-900 dark:text-white">Secure Your Account</DialogTitle>
            <DialogDescription className="text-neutral-500 dark:text-neutral-400">
              Since this is your first time logging in, you must set a new secure password.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleFirstPasswordChange} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-password" className="text-neutral-700 dark:text-neutral-300">New Password</Label>
              <Input
                id="new-password"
                type="password"
                value={newPassword.new}
                onChange={(e) => setNewPassword({ ...newPassword, new: e.target.value })}
                required
                className="h-11 rounded-xl bg-white dark:bg-neutral-800 dark:border-neutral-700 dark:text-white"
                placeholder="Minimum 6 characters"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password" className="text-neutral-700 dark:text-neutral-300">Confirm Password</Label>
              <Input
                id="confirm-password"
                type="password"
                value={newPassword.confirm}
                onChange={(e) => setNewPassword({ ...newPassword, confirm: e.target.value })}
                required
                className="h-11 rounded-xl bg-white dark:bg-neutral-800 dark:border-neutral-700 dark:text-white"
                placeholder="Repeat new password"
              />
            </div>
            <Button type="submit" className="w-full h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-xl font-bold mt-4 hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all" disabled={loading}>
              {loading ? 'Updating...' : 'Set New Password'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Login;
