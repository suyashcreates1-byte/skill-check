import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { VerifiedTranscriptCard } from '../components/VerifiedTranscriptCard';
import { useSession } from '../context/SessionContext';

const LEDGER_ROWS = [
  {
    index: '01',
    title: 'Output & Process Proof',
    summary:
      'Complete real work across four tracks — browser-run JavaScript tests (self-run, unverified) for Technology and Biology, or structured rubric-graded briefs for Commerce and Arts — while edit cadence and test milestones record your workflow',
    meta: 'Browser Tests · Rubric Grading',
  },
  {
    index: '02',
    title: 'Targeted Defense & ECDSA Seal',
    summary:
      'Respond to one targeted follow-up question generated from your actual submission in a short video defense. Artifact, telemetry, explanation, prompt, and video SHA-256 commitments are sealed into an ECDSA P-256 credential',
    meta: 'ECDSA P-256 · Zero Leak',
  },
  {
    index: '03',
    title: 'Human Review Without Resume Bias',
    summary:
      'Share a stackable proof-of-work credential built for fair evaluation rather than keyword screening. Authorized reviewers inspect cryptographic signatures, private video proofs, and process playbacks in one view',
    meta: 'Role-Based Access · Audit Trail',
  },
];

export function LandingPage() {
  const navigate = useNavigate();
  const { recentReceipts, curricula, opportunities, selectedDomain, user, signInWithGoogle } =
    useSession();
  const [signingIn, setSigningIn] = useState(false);

  const featuredReceipt = recentReceipts[0] || null;

  const handleGetStarted = async () => {
    setSigningIn(true);
    try {
      const ok = await signInWithGoogle();
      if (ok) {
        navigate('/workspace');
      }
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
      {/* Hero Asymmetric Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 py-16 sm:py-20 lg:py-24 border-b border-white/[0.08] items-stretch">
        {/* Left Hero Copy (7 cols) */}
        <div className="lg:col-span-7 flex flex-col justify-between">
          <div>
            <p className="text-[12px] font-medium text-[#C6FF4D] mb-6">
              Stackable Proof-of-Work Standard · Four Tracks
            </p>
            <h1 className="font-display font-semibold text-[clamp(2.75rem,5.2vw,4.5rem)] leading-[1.03] tracking-[-0.03em] text-[#F5F5F5] [text-wrap:balance] max-w-[14ch]">
              Proof of work, not proof of resume
            </h1>
            <p className="mt-7 text-[16px] sm:text-[17px] leading-[1.65] text-[#A4A8B0] max-w-[56ch]">
              Tamper-evident proof of real ability across engineering, biology, commerce, and design — without exposing your proprietary code or private video
            </p>

            {/* Primary CTAs */}
            <div className="mt-10 flex flex-wrap items-center gap-3.5">
              {user ? (
                <Link
                  to="/workspace"
                  className="inline-flex items-center gap-2 px-6 py-3 text-[13px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] transition-colors whitespace-nowrap"
                >
                  <span>Open Workspace</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleGetStarted()}
                  className="inline-flex items-center gap-2.5 px-6 py-3 text-[13px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <svg
                    width="15"
                    height="15"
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
                  <span>{signingIn ? 'Signing in…' : 'Get Started with Google'}</span>
                  {!signingIn && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </button>
              )}
              <Link
                to="/verify"
                className="px-6 py-3 text-[13px] font-medium border border-white/[0.14] bg-[#111318]/80 backdrop-blur-md text-[#F5F5F5] rounded-[8px] hover:border-white/[0.3] hover:bg-[#171A21]/90 transition-colors whitespace-nowrap"
              >
                Verify a Credential
              </Link>
            </div>
            {!user && (
              <p className="mt-4 text-[12px] text-[#A4A8B0]">
                One-click sign-in · Recruiters and verifiers can inspect credentials publicly at{' '}
                <Link to="/verify" className="text-[#F5F5F5] underline underline-offset-4 hover:text-[#C6FF4D]">
                  /verify
                </Link>
              </p>
            )}
          </div>

          <div className="mt-14 pt-6 border-t border-white/[0.08] flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-[#A4A8B0] tabular-nums">
            <span>Track: {selectedDomain}</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span>{curricula.length} Role Blueprints</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span>{opportunities.length} Open Roles</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span>{recentReceipts.length} Public Credentials</span>
          </div>
        </div>

        {/* Right Live Credential Card (5 cols) */}
        <div className="lg:col-span-5 flex flex-col justify-center">
          {featuredReceipt ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[11px] text-[#A4A8B0]">
                  Latest Credential · {featuredReceipt.serialNumber}
                </p>
                <Link
                  to={`/receipt/${encodeURIComponent(featuredReceipt.serialNumber)}`}
                  className="text-[12px] font-medium text-[#C6FF4D] hover:underline underline-offset-4"
                >
                  Inspect
                </Link>
              </div>
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('a')) return;
                  navigate(`/receipt/${encodeURIComponent(featuredReceipt.serialNumber)}`);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/receipt/${encodeURIComponent(featuredReceipt.serialNumber)}`);
                  }
                }}
                className="cursor-pointer transition-transform duration-150 hover:-translate-y-0.5"
              >
                <VerifiedTranscriptCard receipt={featuredReceipt} source="firestore" />
              </div>
            </div>
          ) : (
            <div className="credential-sheet rounded-[12px] p-7 sm:p-8 space-y-5">
              <p className="text-[12px] font-medium text-[#C6FF4D]">
                Cryptographic Ledger
              </p>
              <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.02em] text-[#F5F5F5] leading-tight">
                Sign in to issue your first verified skill credential
              </h2>
              <p className="text-[13.5px] leading-relaxed text-[#A4A8B0]">
                Every completed verification check mints a real ECDSA P-256 signed credential stored in Cloud Firestore alongside optional encrypted-access video defense for authorized reviewers
              </p>
              <div className="pt-2 flex flex-wrap gap-3">
                {user ? (
                  <Link
                    to="/workspace"
                    className="px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] transition-colors"
                  >
                    Open Workspace
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleGetStarted()}
                    className="px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {signingIn ? 'Signing in…' : 'Continue with Google'}
                  </button>
                )}
                <Link
                  to="/verify"
                  className="px-4 py-2 text-[12px] font-medium border border-white/[0.14] text-[#F5F5F5] rounded-[6px] hover:border-white/[0.3] transition-colors"
                >
                  Verify Credential
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3-Row Verification Protocol Ledger */}
      <section aria-label="Verification Protocol" className="py-14 sm:py-20">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#F5F5F5]">
            Protocol Architecture
          </h2>
          <span className="text-[12px] text-[#A4A8B0]">
            Three-stage cryptographic and human review loop
          </span>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5">
          {LEDGER_ROWS.map((row) => (
            <div
              key={row.index}
              className="glass-panel rounded-[12px] p-6 sm:p-7 flex flex-col justify-between gap-6"
            >
              <div className="space-y-3">
                <span className="font-mono text-[12px] font-semibold text-[#C6FF4D] tabular-nums">
                  {row.index}
                </span>
                <h3 className="text-xl font-semibold tracking-[-0.02em] text-[#F5F5F5] leading-snug">
                  {row.title}
                </h3>
                <p className="text-[13.5px] leading-[1.65] text-[#A4A8B0]">
                  {row.summary}
                </p>
              </div>
              <p className="font-mono text-[11px] text-[#A4A8B0]/80 pt-4 border-t border-white/[0.08]">
                {row.meta}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
