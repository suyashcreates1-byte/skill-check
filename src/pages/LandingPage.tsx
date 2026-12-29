import { Link, useNavigate } from 'react-router-dom';
import { VerifiedTranscriptCard } from '../components/VerifiedTranscriptCard';
import { useSession } from '../context/SessionContext';

const LEDGER_ROWS = [
  {
    index: '01',
    title: 'Output & Process Proof',
    summary:
      'Complete real work across four tracks—isolated JavaScript debugging for Technology and Biology, or structured rubric-graded case briefs for Commerce and Arts—while live edit cadence and test milestones record authentic execution.',
    meta: 'Node VM · Gemini Rubric',
  },
  {
    index: '02',
    title: 'Targeted Defense & ECDSA Seal',
    summary:
      'Answer one specific follow-up curveball generated from your actual submission in a short video defense. Artifact, telemetry, explanation, curveball prompt, and video SHA-256 hashes are sealed into an ECDSA P-256 transcript.',
    meta: 'ECDSA P-256 · Zero Leak',
  },
  {
    index: '03',
    title: 'Human Review Without Resume Bias',
    summary:
      'Share a stackable proof-of-work transcript—a fair, tamper-evident snapshot of real work rather than a single-test verdict on your career. Verified recruiters inspect signatures, private video proofs, and process playbacks.',
    meta: 'Firestore RBAC · Anti-Bias',
  },
];

export function LandingPage() {
  const navigate = useNavigate();
  const { recentReceipts, curricula, opportunities, selectedDomain, user, signInWithGoogle } =
    useSession();

  const featuredReceipt = recentReceipts[0] || null;

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
      {/* Asymmetric 7 / 5 Print Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#D6D1C7]">
        {/* Left Editorial Column (7 cols) */}
        <div className="lg:col-span-7 py-12 sm:py-16 lg:py-20 lg:pr-12 lg:border-r lg:border-[#D6D1C7] flex flex-col justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852] mb-6">
              Stackable Proof-of-Work Transcript Standard · 4 Tracks
            </p>
            <h1 className="font-display text-[clamp(2.75rem,5.2vw,4.5rem)] leading-[1.03] tracking-[-0.015em] text-[#181817] [text-wrap:balance] max-w-[16ch]">
              Prove what you can build. Keep your source work private.
            </h1>
            <p className="mt-7 text-[16px] leading-[1.68] text-[#5C5852] max-w-[58ch]">
              SkillCheck issues fair, tamper-evident Stackable Proof-of-Work Transcripts across Technology, Biology, Commerce, and Arts. Each receipt is an honest snapshot of real work designed to reduce resume-screening bias—never a single-test verdict on your career.
            </p>

            {/* Primary CTAs */}
            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <Link
                to="/workspace"
                className="px-6 py-3 text-[13px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors whitespace-nowrap"
              >
                Open Verification Workspace
              </Link>
              <Link
                to="/verify"
                className="px-6 py-3 text-[13px] font-medium border border-[#181817] bg-transparent text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] transition-colors whitespace-nowrap"
              >
                Verify a Skill Receipt
              </Link>
              {!user && (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="px-5 py-3 text-[13px] font-medium text-[#5C5852] underline underline-offset-4 hover:text-[#181817] cursor-pointer whitespace-nowrap"
                >
                  Sign in with Google
                </button>
              )}
            </div>
          </div>

          <div className="mt-12 pt-5 border-t border-[#D6D1C7] flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-[11px] text-[#5C5852] tabular-nums">
            <span>Active Track: {selectedDomain}</span>
            <span aria-hidden="true">·</span>
            <span>{curricula.length} Role Blueprints</span>
            <span aria-hidden="true">·</span>
            <span>{opportunities.length} Campus Opportunities</span>
            <span aria-hidden="true">·</span>
            <span>{recentReceipts.length} Public Receipts Indexed</span>
          </div>
        </div>

        {/* Right Live Record Column (5 cols) */}
        <div className="lg:col-span-5 py-10 lg:py-16 lg:pl-12 flex flex-col justify-center">
          {featuredReceipt ? (
            <>
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#5C5852]">
                  Latest Public Receipt · {featuredReceipt.serialNumber}
                </p>
                <Link
                  to={`/receipt/${encodeURIComponent(featuredReceipt.serialNumber)}`}
                  className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#C83E2B] hover:underline"
                >
                  Inspect →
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
            </>
          ) : (
            <div className="transcript-sheet border border-[#D6D1C7] rounded-[3px] p-7 space-y-5">
              <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#5C5852]">
                Live Registry Empty
              </p>
              <h2 className="font-display text-3xl text-[#181817] leading-tight">
                Sign in to mint your first cryptographic skill receipt.
              </h2>
              <p className="text-[13.5px] leading-relaxed text-[#5C5852]">
                Every completed debugging lab produces a real ECDSA P-256 signed transcript stored in Cloud Firestore alongside optional chunked video proof for human reviewers.
              </p>
              <div className="pt-2 flex flex-wrap gap-3">
                <Link
                  to="/workspace"
                  className="px-4 py-2 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px]"
                >
                  Go to Workspace
                </Link>
                <Link
                  to="/review"
                  className="px-4 py-2 text-[12px] font-medium border border-[#D6D1C7] text-[#181817] rounded-[2px] hover:border-[#181817]"
                >
                  Reviewer Desk
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3-Row Numbered Architectural Ledger */}
      <section aria-label="Verification Architecture" className="py-10 sm:py-14">
        <div className="flex items-baseline justify-between gap-4 pb-5 border-b border-[#D6D1C7]">
          <h2 className="font-display text-2xl sm:text-3xl text-[#181817]">
            Protocol Architecture
          </h2>
          <span className="font-mono text-[11px] text-[#5C5852]">
            Three-Stage Human + Cryptographic Loop
          </span>
        </div>

        <div className="divide-y divide-[#D6D1C7]">
          {LEDGER_ROWS.map((row) => (
            <div
              key={row.index}
              className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-8 py-8 items-baseline"
            >
              <div className="md:col-span-2 font-mono text-sm font-medium text-[#C83E2B] tabular-nums">
                {row.index}
              </div>
              <div className="md:col-span-3">
                <h3 className="font-display text-2xl text-[#181817] leading-snug">
                  {row.title}
                </h3>
              </div>
              <div className="md:col-span-5 text-[14px] leading-[1.68] text-[#5C5852]">
                {row.summary}
              </div>
              <div className="md:col-span-2 md:text-right font-mono text-[11px] text-[#5C5852]">
                {row.meta}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
