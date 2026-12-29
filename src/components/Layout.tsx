import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useSession } from '../context/SessionContext';
import { SKILL_DOMAINS, type SkillDomain } from '../types/skillcheck';
import { DomainSelectorModal } from './DomainSelectorModal';

const NAV_ITEMS = [
  { to: '/workspace', label: 'Workspace' },
  { to: '/verify', label: 'Verify Receipt' },
  { to: '/campus-match', label: 'Campus Match' },
  { to: '/review', label: 'Reviewer Desk' },
  { to: '/roi', label: 'Education ROI' },
];

export function Layout({ children }: { children: ReactNode }) {
  const {
    user,
    profile,
    selectedDomain,
    domainUpdating,
    isReviewerVerified,
    authError,
    firebaseStatus,
    filteredCurricula,
    filteredOpportunities,
    signInWithGoogle,
    signOutUser,
    selectDomain,
    clearAuthError,
  } = useSession();

  const firebaseLabel =
    firebaseStatus === 'connected'
      ? 'CONNECTED'
      : firebaseStatus === 'checking'
        ? 'CHECKING'
        : firebaseStatus === 'offline'
          ? 'OFFLINE'
          : 'DEGRADED';

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4EF] text-[#181817]">
      <DomainSelectorModal />

      {/* Editorial Masthead */}
      <header className="border-b border-[#D6D1C7] bg-[#F6F4EF]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 h-[68px] sm:h-[72px] flex items-center justify-between gap-3 sm:gap-5">
          {/* Brand Mark */}
          <Link
            to="/"
            className="flex flex-col justify-center shrink-0 focus-visible:outline-offset-4"
          >
            <span className="font-mono text-[14px] sm:text-[15px] font-semibold tracking-[0.14em] sm:tracking-[0.18em] text-[#181817] leading-none">
              SKILLCHECK
            </span>
            <span className="hidden xl:block font-mono text-[9px] tracking-[0.11em] text-[#5C5852] mt-1.5 whitespace-nowrap leading-none">
              STACKABLE PROOF-OF-WORK TRANSCRIPTS
            </span>
          </Link>

          {/* 5 Product Navigation Links */}
          <nav
            aria-label="Primary"
            className="hidden lg:flex items-center gap-5 xl:gap-6 text-[13px] font-medium text-[#5C5852]"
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

          {/* Right Domain Switcher & Auth Controls */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Quick Switch Domain dropdown for judges & multi-disciplinary learners */}
            <label className="sr-only" htmlFor="header-domain-switcher">
              Switch Domain
            </label>
            <select
              id="header-domain-switcher"
              aria-label="Switch Domain"
              disabled={domainUpdating}
              value={selectedDomain}
              onChange={(e) => void selectDomain(e.target.value as SkillDomain)}
              className="px-2 sm:px-2.5 py-1.5 font-mono text-[10.5px] sm:text-[11px] font-medium border border-[#D6D1C7] bg-[#ECE8DF] text-[#181817] rounded-[2px] hover:border-[#181817] cursor-pointer disabled:opacity-60"
            >
              {SKILL_DOMAINS.map((domain) => (
                <option key={domain} value={domain}>
                  {domain}
                </option>
              ))}
            </select>

            {user ? (
              <>
                <span className="hidden xl:inline text-[12px] font-medium text-[#181817] max-w-[120px] truncate">
                  {profile?.displayName || user.displayName || 'User'}
                </span>
                <span
                  className={`hidden sm:inline font-mono text-[9.5px] font-semibold tracking-[0.08em] uppercase px-2 py-1 border rounded-[2px] whitespace-nowrap ${
                    isReviewerVerified
                      ? 'border-[#C83E2B] bg-[#FBECE9] text-[#C83E2B]'
                      : 'border-[#D6D1C7] bg-[#FBFAF6] text-[#5C5852]'
                  }`}
                >
                  {isReviewerVerified ? 'Reviewer' : 'Student'}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-3.5 sm:px-4 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in with Google
              </button>
            )}
          </div>
        </div>

        {/* Tablet & Mobile navigation row */}
        <nav
          aria-label="Mobile"
          className="lg:hidden border-t border-[#D6D1C7] px-4 sm:px-8 py-2.5 flex items-center gap-5 overflow-x-auto text-[12px] font-medium text-[#5C5852]"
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

      {/* Auth Error Banner */}
      {authError && (
        <div className="border-b border-[#C83E2B] bg-[#FBECE9]">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-2.5 flex items-center justify-between gap-4 text-[12px] text-[#7E2317]">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="font-mono text-[11px] underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full">{children}</main>

      {/* Editorial Footer */}
      <footer className="border-t border-[#D6D1C7] bg-[#F6F4EF] mt-16">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="font-mono text-[11px] tracking-[0.06em] text-[#5C5852] tabular-nums">
            FIRESTORE: {firebaseLabel} · TRACK: {selectedDomain.toUpperCase()} · CHECKS: {filteredCurricula.length} · ROLES: {filteredOpportunities.length}
          </p>
          <p className="font-mono text-[11px] text-[#5C5852]">
            SkillCheck · Stackable Proof-of-Work Transcript Ledger
          </p>
        </div>
      </footer>
    </div>
  );
}
