import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { BrandLogo } from './BrandLogo';

interface RequireAuthProps {
  children: ReactNode;
  pageLabel: string;
  description?: string;
}

export function RequireAuth({
  children,
  pageLabel,
  description = 'Sign in with Google to save your progress, generate cryptographic proofs, and keep your workspace synced across devices.',
}: RequireAuthProps) {
  const { authReady, user, authError, signInWithGoogle, clearAuthError } = useSession();
  const location = useLocation();
  const [signingIn, setSigningIn] = useState(false);

  if (!authReady) {
    return (
      <div className="max-w-[520px] mx-auto px-5 sm:px-8 py-24 flex flex-col items-center text-center gap-4">
        <BrandLogo iconOnly size={36} className="opacity-90" />
        <p className="font-mono text-[12px] text-[#A4A8B0]">
          Checking session…
        </p>
      </div>
    );
  }

  if (user) {
    return <>{children}</>;
  }

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="max-w-[560px] mx-auto px-5 sm:px-8 py-16 sm:py-24">
      <section className="glass-panel rounded-[14px] p-7 sm:p-10 space-y-6 text-center">
        <div className="flex flex-col items-center gap-4">
          <BrandLogo iconOnly size={40} />
          <div className="space-y-2">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#C6FF4D]">
              Sign In Required · {pageLabel}
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#F5F5F5] leading-tight">
              Continue to {pageLabel}
            </h1>
            <p className="text-[14px] leading-relaxed text-[#A4A8B0] max-w-[44ch] mx-auto">
              {description}
            </p>
          </div>
        </div>

        {authError && (
          <div className="p-3 rounded-[8px] border border-red-500/35 bg-red-950/45 text-[12.5px] text-red-200 flex items-center justify-between gap-3 text-left">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="font-mono text-[11px] underline shrink-0 cursor-pointer hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="space-y-3 pt-1">
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleSignIn()}
            className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 text-[14px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] transition-colors cursor-pointer disabled:opacity-60"
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="shrink-0"
            >
              <path
                fill="#08090B"
                d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.09v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.51Z"
              />
              <path
                fill="#08090B"
                d="M12 22c2.76 0 5.07-.91 6.76-2.46l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A9.99 9.99 0 0 0 12 22Z"
              />
              <path
                fill="#08090B"
                d="M6.28 13.75A6.01 6.01 0 0 1 5.96 12c0-.61.11-1.2.32-1.75V7.61H2.87A9.99 9.99 0 0 0 2 12c0 1.61.39 3.14 1.08 4.39l3.2-2.64Z"
              />
              <path
                fill="#08090B"
                d="M12 6.04c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.07 2.98 14.76 2 12 2a9.99 9.99 0 0 0-9.13 5.61l3.41 2.64c.81-2.41 3.06-4.21 5.72-4.21Z"
              />
            </svg>
            <span>{signingIn ? 'Opening Google Sign-In…' : 'Continue with Google'}</span>
            {!signingIn && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
          </button>

          <p className="text-[12px] text-[#A4A8B0]">
            You&apos;ll return directly to{' '}
            <span className="font-mono text-[#F5F5F5]">{location.pathname}</span>{' '}
            (or track selection on your first sign-in).
          </p>
        </div>

        <div className="pt-5 border-t border-white/[0.08] flex flex-wrap items-center justify-center gap-4 text-[12px] text-[#A4A8B0]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#C6FF4D]" aria-hidden="true" />
            <span>Zero password storage</span>
          </span>
          <span aria-hidden="true" className="text-white/20">·</span>
          <Link
            to="/verify"
            className="text-[#F5F5F5] hover:text-[#C6FF4D] transition-colors underline underline-offset-4"
          >
            Verify a shared credential without signing in
          </Link>
        </div>
      </section>
    </div>
  );
}
