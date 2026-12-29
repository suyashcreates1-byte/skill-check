import { Link, useNavigate } from 'react-router-dom';
import { VerifiedTranscriptCard } from '../components/VerifiedTranscriptCard';
import { useSession } from '../context/SessionContext';

const LEDGER_ROWS = [
  {
    index: '01',
    title: 'Proof-of-Process',
    summary:
      'Replace static multiple-choice quizzes with compact two-minute debugging labs. Keystroke cadence, edit milestones, paste events, and test runs build a tamper-evident work trace alongside the final patch.',
    meta: 'Telemetry Hash · Local Capture',
  },
  {
    index: '02',
    title: 'Confidential TEE Grading',
    summary:
      'Submissions are evaluated inside a Trusted Execution Environment with zero source retention. The enclave computes test correctness, integrity, and reasoning scores and emits a signed attestation quote.',
    meta: 'Intel TDX · Zero Retention',
  },
  {
    index: '03',
    title: 'Zero-Leak Campus Credentials',
    summary:
      'Students share compact verification receipts with hackathon teams, engineering clubs, and tutors. Reviewers confirm authentic competence via SHA-256 hashes without ever accessing private student code.',
    meta: 'Public Verification · Immutable',
  },
];

export function LandingPage() {
  const navigate = useNavigate();
  const { demoReceipt, demoReceiptSource, activateJudgeMode } = useSession();

  const handleLaunchJudge = () => {
    activateJudgeMode();
    navigate('/workspace');
  };

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8">
      {/* Asymmetric 7 / 5 Print Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#D6D1C7]">
        {/* Left Editorial Column (7 cols) */}
        <div className="lg:col-span-7 py-12 sm:py-16 lg:py-20 lg:pr-12 lg:border-r lg:border-[#D6D1C7] flex flex-col justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852] mb-6">
              Academic Verification Standard · Issue 01
            </p>
            <h1 className="font-display text-[clamp(2.75rem,5.2vw,4.5rem)] leading-[1.03] tracking-[-0.015em] text-[#181817] [text-wrap:balance] max-w-[16ch]">
              Prove what you can build. Keep your source code private.
            </h1>
            <p className="mt-7 text-[16px] leading-[1.68] text-[#5C5852] max-w-[58ch]">
              SkillCheck replaces AI-gamed quizzes with short, hands-on debugging labs sealed inside a Trusted Execution Environment. Students graduate with cryptographically attested receipts that campus teams verify without ever reading raw code.
            </p>

            {/* Primary CTAs */}
            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={handleLaunchJudge}
                className="px-6 py-3 text-[13px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors whitespace-nowrap cursor-pointer"
              >
                Launch Instant Judge Mode
              </button>
              <Link
                to="/verify"
                className="px-6 py-3 text-[13px] font-medium border border-[#181817] bg-transparent text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] transition-colors whitespace-nowrap"
              >
                Verify a Skill Receipt
              </Link>
            </div>
          </div>

          <div className="mt-12 pt-5 border-t border-[#D6D1C7] flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-[11px] text-[#5C5852]">
            <span>3 Debugging Challenges Seeded</span>
            <span aria-hidden="true">·</span>
            <span>5 Campus Roles Indexed</span>
            <span aria-hidden="true">·</span>
            <span>Public Receipt Ledger</span>
          </div>
        </div>

        {/* Right Specimen Column (5 cols) */}
        <div className="lg:col-span-5 py-10 lg:py-16 lg:pl-12 flex flex-col justify-center">
          <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#5C5852] mb-3.5">
            Specimen Record · {demoReceipt.serialNumber}
          </p>
          <VerifiedTranscriptCard receipt={demoReceipt} source={demoReceiptSource} />
        </div>
      </section>

      {/* Below the fold: 3-Row Numbered Architectural Ledger */}
      <section aria-label="Verification Architecture" className="py-10 sm:py-14">
        <div className="flex items-baseline justify-between gap-4 pb-5 border-b border-[#D6D1C7]">
          <h2 className="font-display text-2xl sm:text-3xl text-[#181817]">
            Protocol Architecture
          </h2>
          <span className="font-mono text-[11px] text-[#5C5852]">
            Three-Stage Attestation Sheet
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
