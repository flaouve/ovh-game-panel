import { useState } from 'react';
import { Eye, EyeOff, Lock, User, AlertCircle, Moon, Sun } from 'lucide-react';
import { apiClient } from '../utils/api';
import { useTheme } from '../contexts/ThemeContext';

interface LoginProps {
  onLogin: () => void;
}

export function Login({ onLogin }: LoginProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const normalizedError = error.trim().toLowerCase();
  const showError = Boolean(error);
  const isCredentialError =
    normalizedError.includes('invalid credential') ||
    normalizedError.includes('invalid username or password');
  const errorTitle = isCredentialError ? 'Incorrect username or password' : 'Unable to sign in';
  const errorMessage = isCredentialError
    ? 'Please verify your login details and try again.'
    : error;

  const handleUsernameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (error) setError('');
    setUsername(e.target.value);
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (error) setError('');
    setPassword(e.target.value);
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) {
      setError('Please enter both username and password');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.login(username, password);
      if (response.token) {
        onLogin();
        return;
      }
      setError('Unexpected login response');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Invalid username or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10 transition-colors"
      style={{ background: 'var(--pal-gradient-bg)' }}
    >
      <div
        aria-hidden="true"
        className="pal-ambient-orb pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-[var(--pal-accent)]/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pal-ambient-orb pointer-events-none absolute -right-24 bottom-10 h-72 w-72 rounded-full bg-[var(--pal-carrot)]/10 blur-3xl"
        style={{ animationDelay: '-4.5s' }}
      />
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute right-5 top-5 inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors"
        style={{
          background: 'var(--pal-card)',
          borderColor: 'var(--pal-border)',
          color: 'var(--pal-text-muted)',
        }}
      >
        {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="w-full max-w-md">
        <div className="mb-7 flex flex-col items-center gap-3 text-center">
          <div className="flex flex-col items-center gap-2.5">
            <img
              src="/pal-mascot.png"
              alt="Pal Game Panel"
              className="pal-mascot-float h-24 w-auto select-none object-contain drop-shadow-md"
              draggable={false}
            />
            <div className="flex flex-col items-center leading-tight">
              <span
                className="text-2xl font-bold tracking-tight"
                style={{ color: 'var(--pal-text)' }}
              >
                Pal Game Panel
              </span>
              <span
                className="mt-0.5 text-xs font-medium"
                style={{ color: 'var(--pal-text-muted)' }}
              >
                Sign in to manage your game servers
              </span>
            </div>
          </div>
        </div>

        <div
          className="pal-view-enter overflow-hidden rounded-2xl border"
          style={{
            background: 'var(--pal-card)',
            borderColor: 'var(--pal-border)',
            boxShadow: 'var(--pal-shadow-card)',
          }}
        >
          <div className="px-7 py-7 sm:px-8 sm:py-8">
            <form onSubmit={handleCredentialsSubmit} className="space-y-5">
              {showError && (
                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-xl border p-3"
                  style={{
                    background: isDark ? 'rgba(201, 42, 42, 0.14)' : '#fef2f2',
                    borderColor: isDark ? 'rgba(248, 113, 113, 0.35)' : '#fecaca',
                  }}
                >
                  <AlertCircle
                    className="mt-0.5 h-5 w-5 flex-shrink-0"
                    style={{ color: isDark ? '#f87171' : '#dc2626' }}
                  />
                  <div>
                    <p
                      className="text-sm font-semibold"
                      style={{ color: isDark ? '#fecaca' : '#991b1b' }}
                    >
                      {errorTitle}
                    </p>
                    <p
                      className="mt-0.5 text-sm"
                      style={{ color: isDark ? '#fca5a5' : '#b91c1c' }}
                    >
                      {errorMessage}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="username"
                  className="block text-sm font-medium"
                  style={{ color: 'var(--pal-text)' }}
                >
                  Username
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <User className="h-4 w-4" style={{ color: 'var(--pal-text-muted)' }} />
                  </div>
                  <input
                    id="username"
                    type="text"
                    value={username}
                    onChange={handleUsernameChange}
                    placeholder="Enter your username"
                    autoComplete="username"
                    className="w-full rounded-xl border py-2.5 pl-9 pr-4 text-sm transition-colors focus:outline-none focus:ring-2"
                    style={{
                      background: 'var(--pal-input)',
                      borderColor: showError ? 'var(--pal-danger)' : 'var(--pal-border)',
                      color: 'var(--pal-text)',
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="password"
                  className="block text-sm font-medium"
                  style={{ color: 'var(--pal-text)' }}
                >
                  Password
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <Lock className="h-4 w-4" style={{ color: 'var(--pal-text-muted)' }} />
                  </div>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={handlePasswordChange}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    className="w-full rounded-xl border py-2.5 pl-9 pr-10 text-sm transition-colors focus:outline-none focus:ring-2"
                    style={{
                      background: 'var(--pal-input)',
                      borderColor: showError ? 'var(--pal-danger)' : 'var(--pal-border)',
                      color: 'var(--pal-text)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 transition-colors"
                    style={{ color: 'var(--pal-text-muted)', background: 'transparent', border: 'none' }}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 w-full rounded-xl py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  background: 'var(--pal-primary)',
                  color: 'var(--pal-primary-foreground)',
                  border: 'none',
                  cursor: loading ? 'not-allowed' : 'pointer',
                }}
              >
                {loading ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>

        <p className="mt-6 text-center text-xs" style={{ color: 'var(--pal-text-muted)' }}>
          © 2026 Pal Labs (Deniz). Forked from OVHcloud Game Panel (Apache 2.0).
        </p>
      </div>
    </div>
  );
}
