import type { ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useSession } from '../context/SessionContext';

const NAV_ITEMS = [
  { to: '/workspace', label: 'Workspace' },
  { to: '/verify', label: 'Verify Receipt' },
  { to: '/campus-match', label: 'Campus Match' },
  { to: '/roi', label: 'Education ROI' },
];

export function Layout({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const {
    user,
    profile,
    judgeMode,
    judgeProfile,
    authError,
    firebaseStatus,
    challenges,
    challengesSource,
    signInWithGoogle,
    signOutUser,
    activateJudgeMode,
    exitJudgeMode,
    clearAuthError,
  } = useSession();

  const authLabel = user
    ? 'Signed In'
    : judgeMode
      ? 'Judge Preview'
      : 'Guest';

  const firebaseLabel =
    firebaseStatus === 'connected'
      ? 'CONNECTED'
      : firebaseStatus === 'checking'
        ? 'CHECKING'
        : firebaseStatus === 'offline'
          ? 'OFFLINE'
          : 'DEGRADED';

  const handleJudgeClick = () => {
    activateJudgeMode();
    navigate('/workspace');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4EF] text-[#181817]">
      {/* Editorial Masthead */}
      <header className="border-b border-[#D6D1C7] bg-[#F6F4EF]">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 h-[72px] flex items-center justify-between gap-6">
          {/* Brand Mark */}
          <Link
            to="/"
            className="flex flex-col justify-center shrink-0 group focus-visible:outline-offset-4"
          >
            <span className="font-mono text-[15px] font-semibold tracking-[0.18em] text-[#181817] leading-none">
              SKILLCHECK
            </span>
            <span className="hidden xl:block font-mono text-[9px] tracking-[0.11em] text-[#5C5852] mt-1.5 whitespace-nowrap leading-none">
              VOL. 01 · HARDWARE-ATTESTED STUDENT CREDENTIALS
            </span>
          </Link>

          {/* 4 Product Navigation Links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 lg:gap-7 text-[13px] font-medium text-[#5C5852]"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `whitespace-nowrap shrink-0 py-1 border-b transition-colors ${
                    isActive
                      ? 'text-[#181817] border-[#C83E2B]'
                      : 'border-transparent hover:text-[#181817] hover:border-[#D6D1C7]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleJudgeClick}
              className="px-3.5 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Instant Judge Mode
            </button>

            {user ? (
              <div className="flex items-center gap-2.5 pl-1 shrink-0">
                <span className="hidden sm:inline text-[12px] font-medium text-[#181817] max-w-[140px] truncate">
                  {profile?.displayName || user.displayName || 'Student'}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="px-3 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-3 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in with Google
              </button>
            )}
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Mobile"
          className="md:hidden border-t border-[#D6D1C7] px-5 py-2.5 flex items-center gap-5 overflow-x-auto text-[12px] font-medium text-[#5C5852]"
        >
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `whitespace-nowrap shrink-0 py-0.5 border-b ${
                  isActive
                    ? 'text-[#181817] border-[#C83E2B]'
                    : 'border-transparent hover:text-[#181817]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>

      {/* Judge Preview Notice */}
      {judgeProfile && (
        <div className="border-b border-[#D6D1C7] bg-[#ECE8DF]">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[12px]">
            <p className="text-[#181817]">
              <span className="font-mono font-semibold text-[#C83E2B] mr-2">
                {judgeProfile.subtitle}
              </span>
              <span className="text-[#5C5852]">
                Local preview active. Sign in with Google to save verified receipts permanently to Cloud Firestore.
              </span>
            </p>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="font-medium text-[#181817] underline underline-offset-4 hover:text-[#C83E2B] transition-colors cursor-pointer"
              >
                Persist with Google
              </button>
              <button
                type="button"
                onClick={exitJudgeMode}
                className="font-mono text-[11px] text-[#5C5852] hover:text-[#181817] cursor-pointer"
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auth Error Banner */}
      {authError && (
        <div className="border-b border-[#C83E2B] bg-[#FBECE9]">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-2.5 flex items-center justify-between gap-4 text-[12px] text-[#7E2317]">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="font-mono text-[11px] underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full">{children}</main>

      {/* Editorial Footer + Monospace Diagnostic Strip */}
      <footer className="border-t border-[#D6D1C7] bg-[#F6F4EF] mt-16">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="font-mono text-[11px] tracking-[0.06em] text-[#5C5852] tabular-nums">
            FIREBASE: {firebaseLabel} · SEEDED CHALLENGES: {challenges.length}
            {challengesSource === 'preview' ? ' (PREVIEW)' : ''} · AUTH: {authLabel}
          </p>
          <p className="font-mono text-[11px] text-[#5C5852]">
            SkillCheck · Confidential Verification Ledger
          </p>
        </div>
      </footer>
    </div>
  );
}
