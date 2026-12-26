import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { SafeUser } from '../types.ts';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: SafeUser) => void;
  initialMode?: 'login' | 'signup' | 'setup-admin';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  onAuthenticated,
  initialMode = 'login',
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'setup-admin'>(initialMode);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [favoriteTeam, setFavoriteTeam] = useState('England');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    apiRequest<{ needsSetup: boolean }>('/api/auth/setup-status')
      .then((res) => setNeedsAdminSetup(res.needsSetup))
      .catch(() => setNeedsAdminSetup(false));
  }, [open, initialMode]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint =
        mode === 'login'
          ? '/api/auth/login'
          : mode === 'signup'
            ? '/api/auth/signup'
            : '/api/auth/setup-admin';
      const body =
        mode === 'login'
          ? { email, password }
          : mode === 'signup'
            ? { name, email, password, favoriteTeam }
            : { name, email, password };

      const res = await apiRequest<{ token: string; user: SafeUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onAuthenticated(res.token, res.user);
      setPassword('');
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F291E]/55 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-[#FFFFFF] border border-[#DDD6C7] p-6 sm:p-8 shadow-xl">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#DDD6C7]">
          <div>
            <p className="text-xs text-[#526056]">KRIKBUZZ LIVE · Member Access</p>
            <h2 id="auth-modal-title" className="text-2xl font-semibold text-[#16241B] mt-1">
              {mode === 'login'
                ? 'Sign in to your seat'
                : mode === 'signup'
                  ? 'Create fan account'
                  : 'Claim first admin account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#526056] hover:text-[#16241B] focus-visible:outline-2 focus-visible:outline-[#173F32]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE2] mt-5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'login' ? 'bg-[#FFFFFF] text-[#16241B] shadow-xs' : 'text-[#526056] hover:text-[#16241B]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'signup' ? 'bg-[#FFFFFF] text-[#16241B] shadow-xs' : 'text-[#526056] hover:text-[#16241B]'
            }`}
          >
            Fan Signup
          </button>
          {needsAdminSetup && (
            <button
              type="button"
              onClick={() => {
                setMode('setup-admin');
                setError(null);
              }}
              className={`flex-1 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'setup-admin'
                  ? 'bg-[#FFFFFF] text-[#9E2A2B] shadow-xs'
                  : 'text-[#526056] hover:text-[#9E2A2B]'
              }`}
            >
              Admin Setup
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode !== 'login' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#16241B] mb-1.5">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Arjun Patel"
                className="w-full h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm text-[#16241B] focus:outline-none focus:border-[#173F32]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#16241B] mb-1.5">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm text-[#16241B] focus:outline-none focus:border-[#173F32]"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#16241B] mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'setup-admin' ? 8 : mode === 'signup' ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'setup-admin' ? 'At least 8 characters' : 'Enter password'}
              className="w-full h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm text-[#16241B] focus:outline-none focus:border-[#173F32]"
            />
          </div>

          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-team" className="block text-xs font-medium text-[#16241B] mb-1.5">
                Preferred side (optional)
              </label>
              <select
                id="auth-team"
                value={favoriteTeam}
                onChange={(e) => setFavoriteTeam(e.target.value)}
                className="w-full h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm text-[#16241B] focus:outline-none focus:border-[#173F32]"
              >
                <option value="England">England</option>
                <option value="Australia">Australia</option>
                <option value="India">India</option>
                <option value="Neutral">Neutral observer</option>
              </select>
            </div>
          )}

          {mode === 'setup-admin' && (
            <p className="text-xs text-[#526056] leading-relaxed">
              One-time bootstrap: no admin password is configured in environment variables yet. Claiming this account locks the setup route immediately.
            </p>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#9E2A2B] bg-[#9E2A2B]/8 px-3 py-2.5">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-[#173F32] hover:bg-[#0F291E] disabled:opacity-60 text-[#F7F4EC] text-sm font-medium transition-colors cursor-pointer"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'signup'
                  ? 'Create Fan Account'
                  : 'Create Admin Account'}
          </button>
        </form>

        <p className="text-[11px] text-[#526056] mt-4 leading-relaxed">
          Session tokens are held securely in memory for your active tab and cleared on sign-out.
        </p>
      </div>
    </div>
  );
};
