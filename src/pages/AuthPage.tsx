import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, LogOut, MailCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function AuthPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const isRegister = location.pathname === '/register';

  const {
    firebaseUser,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerification,
    refreshVerificationStatus,
    logout,
    authError,
    clearAuthError,
  } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen bg-[#09090E] text-[#F4F4F7] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#14141F] border border-white/10 rounded-2xl p-7 space-y-6">
          <div className="w-12 h-12 rounded-xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-300">
            <MailCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold font-display">Verify your email address</h1>
            <p className="text-sm text-[#9898AA] leading-relaxed">
              We sent a verification link to <span className="text-[#F4F4F7] font-medium">{firebaseUser.email}</span>.
              Verify your inbox to unlock real-time chats, media sharing, and voice/video calls.
            </p>
          </div>
          {localError && (
            <div role="alert" className="text-xs text-rose-200 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5">
              {localError}
            </div>
          )}
          {localMsg && (
            <div className="text-xs text-violet-300 bg-violet-500/10 border border-violet-500/20 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{localMsg}</span>
            </div>
          )}
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                setLocalMsg(null);
                setLocalError(null);
                try {
                  const ok = await refreshVerificationStatus();
                  if (ok) {
                    navigate('/', { replace: true });
                  } else {
                    setLocalMsg('Verification not detected yet. Check your spam folder or resend below.');
                  }
                } catch (err) {
                  setLocalError(err instanceof Error ? err.message : 'Unable to check verification status.');
                } finally {
                  setSubmitting(false);
                }
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              I have verified my email
            </button>
            <button
              type="button"
              onClick={async () => {
                setLocalMsg(null);
                setLocalError(null);
                try {
                  await resendVerification();
                  setLocalMsg('Verification email resent.');
                } catch (err) {
                  setLocalError(err instanceof Error ? err.message : 'Unable to resend verification email.');
                }
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1A1A28] hover:bg-[#222234] border border-white/10 text-sm font-medium text-[#E4E4EE] transition-colors"
            >
              Resend verification email
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm text-[#9898AA] hover:text-[#F4F4F7] inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    setLocalMsg(null);
    try {
      await signInWithGoogle();
      navigate('/', { replace: true });
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setLocalMsg(null);
    clearAuthError();
    try {
      if (isRegister) {
        await registerWithEmail(displayName, email, password);
      } else {
        await signInWithEmail(email, password);
        navigate('/', { replace: true });
      }
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090E] text-[#F4F4F7] flex flex-col lg:flex-row">
      {/* Architectural visual split panel */}
      <div className="hidden lg:flex lg:w-5/12 relative overflow-hidden bg-[#0E0E15] border-r border-white/[0.08]">
        <img
          src="/src/assets/images/msbusy_auth_prism_1796200288082.jpg"
          alt="Obsidian architectural prisms with violet refraction"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090E] via-[#09090E]/50 to-transparent" />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <div className="font-display text-xl font-bold tracking-tight text-white">ms.busy</div>
          <div className="space-y-4 max-w-md">
            <h2 className="text-3xl font-semibold font-display leading-tight text-white [text-wrap:balance]">
              Real-time messaging built for focused conversations.
            </h2>
            <p className="text-sm text-[#B8B8C8] leading-relaxed">
              Instant direct threads, moderated group rooms, encrypted media attachments, and
              low-latency voice and video calls in one workspace.
            </p>
          </div>
        </div>
      </div>

      {/* Authentication Form Canvas */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[420px] space-y-8">
          <div className="space-y-2">
            <div className="lg:hidden font-display text-lg font-bold tracking-tight text-white mb-4">
              ms.busy
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold font-display tracking-tight">
              {isRegister ? 'Create your account' : 'Sign in to ms.busy'}
            </h1>
            <p className="text-sm text-[#9898AA]">
              {isRegister
                ? 'Join your team for real-time threads, media, and calls.'
                : 'Welcome back. Choose Google or your account credentials.'}
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-sm text-rose-200 leading-relaxed"
            >
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={handleGoogleSignIn}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-white text-[#09090E] hover:bg-[#ECECF2] font-medium text-sm inline-flex items-center justify-center gap-3 transition-colors disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
            )}
            Continue with Google
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-white/[0.08]" />
            <span className="shrink-0 mx-4 text-xs text-[#68687B]">or with email</span>
            <div className="flex-grow border-t border-white/[0.08]" />
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {isRegister && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="block text-xs font-medium text-[#B8B8C8]">
                  Display name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  maxLength={60}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#14141F] border border-white/10 text-sm text-[#F4F4F7] placeholder:text-[#68687B] focus:outline-none focus:ring-2 focus:ring-violet-500/70"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#B8B8C8]">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#14141F] border border-white/10 text-sm text-[#F4F4F7] placeholder:text-[#68687B] focus:outline-none focus:ring-2 focus:ring-violet-500/70"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#B8B8C8]">
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full min-h-[44px] px-3.5 py-2.5 pr-11 rounded-xl bg-[#14141F] border border-white/10 text-sm text-[#F4F4F7] placeholder:text-[#68687B] focus:outline-none focus:ring-2 focus:ring-violet-500/70"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[#9898AA] hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isRegister ? 'Create account' : 'Sign in'}</span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <p className="text-sm text-[#9898AA] text-center">
            {isRegister ? 'Already have an account?' : 'New to ms.busy?'}{' '}
            <Link
              to={isRegister ? '/login' : '/register'}
              onClick={clearAuthError}
              className="text-violet-400 hover:text-violet-300 font-medium"
            >
              {isRegister ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
