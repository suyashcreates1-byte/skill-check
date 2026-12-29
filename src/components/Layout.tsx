import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { SKILL_DOMAINS, type SkillDomain } from '../types/skillcheck';
import { DeepSpaceBackdrop } from './DeepSpaceBackdrop';
import { DomainSelectorModal } from './DomainSelectorModal';

const NAV_ITEMS = [
  { to: '/workspace', label: 'Workspace' },
  { to: '/verify', label: 'Verify' },
  { to: '/campus-match', label: 'Match' },
  { to: '/review', label: 'Review' },
  { to: '/roi', label: 'ROI' },
];

export function Layout({ children }: { children: ReactNode }) {
  const {
    user,
    profile,
    selectedDomain,
    domainUpdating,
    isReviewerVerified,
    authError,
    signInWithGoogle,
    signOutUser,
    selectDomain,
    clearAuthError,
  } = useSession();

  return (
    <div className="min-h-screen flex flex-col bg-[#08090B] text-[#F5F5F5] relative">
      <DeepSpaceBackdrop />

      <div className="relative z-10 min-h-screen flex flex-col">
        <DomainSelectorModal />

        {/* Sticky Dark Glass Navigation Bar */}
        <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#08090B]/80 backdrop-blur-md">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
            {/* Brand Mark */}
            <Link
              to="/"
              className="flex items-center gap-2.5 shrink-0 focus-visible:outline-offset-4 whitespace-nowrap"
            >
              <span className="w-7 h-7 rounded-[6px] border border-[#C6FF4D]/40 bg-[#C6FF4D]/10 flex items-center justify-center text-[#C6FF4D]">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#F5F5F5]">
                SkillCheck
              </span>
            </Link>

            {/* Primary Navigation */}
            <nav
              aria-label="Primary"
              className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#A4A8B0]"
            >
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `whitespace-nowrap shrink-0 py-1 border-b transition-colors duration-150 ${
                      isActive
                        ? 'text-[#F5F5F5] border-[#C6FF4D]'
                        : 'border-transparent hover:text-[#F5F5F5]'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            {/* Right Controls: Switch Domain + Auth */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <label className="sr-only" htmlFor="header-domain-switcher">
                Switch Domain
              </label>
              <select
                id="header-domain-switcher"
                aria-label="Switch Domain"
                disabled={domainUpdating}
                value={selectedDomain}
                onChange={(e) => void selectDomain(e.target.value as SkillDomain)}
                className="px-2.5 py-1.5 text-[12px] font-medium border border-white/[0.1] bg-[#111318]/90 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-60"
              >
                {SKILL_DOMAINS.map((domain) => (
                  <option key={domain} value={domain}>
                    {domain}
                  </option>
                ))}
              </select>

              {user ? (
                <>
                  <span className="hidden xl:inline text-[12px] text-[#A4A8B0] max-w-[130px] truncate">
                    {profile?.displayName || user.displayName || 'Account'}
                  </span>
                  <span
                    className={`hidden sm:inline font-mono text-[10px] font-medium tracking-[0.06em] uppercase px-2 py-1 rounded-[4px] border whitespace-nowrap ${
                      isReviewerVerified
                        ? 'border-[#C6FF4D]/35 bg-[#C6FF4D]/10 text-[#C6FF4D]'
                        : 'border-white/[0.1] bg-white/[0.04] text-[#A4A8B0]'
                    }`}
                  >
                    {isReviewerVerified ? 'Reviewer' : 'Member'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="px-3 py-1.5 text-[12px] font-medium border border-white/[0.12] bg-[#111318]/80 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.28] hover:bg-[#191C24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign Out
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="px-3.5 sm:px-4 py-1.5 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>

          {/* Mobile Navigation Row */}
          <nav
            aria-label="Mobile"
            className="md:hidden border-t border-white/[0.08] px-4 sm:px-8 py-2 flex items-center gap-5 overflow-x-auto text-[12px] font-medium text-[#A4A8B0]"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `whitespace-nowrap shrink-0 py-0.5 border-b ${
                    isActive
                      ? 'text-[#F5F5F5] border-[#C6FF4D]'
                      : 'border-transparent hover:text-[#F5F5F5]'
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
          <div className="border-b border-red-500/35 bg-red-950/50 backdrop-blur-md">
            <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-2.5 flex items-center justify-between gap-4 text-[12px] text-red-200">
              <span>{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                className="font-mono text-[11px] underline cursor-pointer shrink-0 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 w-full">{children}</main>

        {/* Clean Minimal Footer */}
        <footer className="border-t border-white/[0.08] bg-[#08090B]/70 backdrop-blur-md mt-20">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-[12px] text-[#A4A8B0]">
            <p className="flex items-center gap-2">
              <span className="font-semibold text-[#F5F5F5]">SkillCheck</span>
              <span aria-hidden="true">·</span>
              <span>Tamper-evident proof-of-work credentials</span>
            </p>
            <div className="flex flex-wrap items-center gap-5">
              <Link to="/workspace" className="hover:text-[#F5F5F5] transition-colors">
                Workspace
              </Link>
              <Link to="/verify" className="hover:text-[#F5F5F5] transition-colors">
                Verify
              </Link>
              <Link to="/campus-match" className="hover:text-[#F5F5F5] transition-colors">
                Match
              </Link>
              <Link to="/review" className="hover:text-[#F5F5F5] transition-colors">
                Review
              </Link>
              <Link to="/roi" className="hover:text-[#F5F5F5] transition-colors">
                ROI
              </Link>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
