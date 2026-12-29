import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchReceiptById } from '../services/firestoreService';
import type { SkillReceipt, TelemetryMilestone } from '../types/skillcheck';

function formatClock(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatIssuedUtc(iso: string) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function truncateMiddle(value: string, lead = 18, tail = 12) {
  if (!value || value.length <= lead + tail + 3) return value;
  return `${value.slice(0, lead)}…${value.slice(-tail)}`;
}

const EMPTY_MILESTONES: TelemetryMilestone[] = [
  {
    timestampSec: 0,
    eventType: 'start',
    testsPassed: 0,
    totalTests: 3,
    summary: 'Challenge session recorded',
  },
];

export function ReceiptPage() {
  const { id } = useParams<{ id: string }>();

  const [receipt, setReceipt] = useState<SkillReceipt | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    let active = true;
    const targetId = (id || '').trim();
    if (!targetId) {
      setError('No receipt serial number provided.');
      setLoading(false);
      return;
    }

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const found = await fetchReceiptById(targetId);
        if (!active) return;
        if (found) {
          setReceipt(found);
          setStepIndex(Math.max(0, (found.processMilestones?.length || 1) - 1));
        } else {
          setReceipt(null);
          setError(`No skill receipt found in Cloud Firestore matching "${targetId}".`);
        }
      } catch (err) {
        if (!active) return;
        setReceipt(null);
        setError(err instanceof Error ? err.message : 'Unable to fetch receipt record.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [id]);

  const milestones = useMemo<TelemetryMilestone[]>(() => {
    if (receipt?.processMilestones && receipt.processMilestones.length > 0) {
      return receipt.processMilestones;
    }
    return EMPTY_MILESTONES;
  }, [receipt]);

  const safeStepIndex = Math.min(stepIndex, milestones.length - 1);
  const currentMilestone = milestones[safeStepIndex];

  const handleCopyJson = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(receipt, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadJson = () => {
    if (!receipt) return;
    const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${receipt.serialNumber}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="max-w-[980px] mx-auto px-5 sm:px-8 py-16">
        <p className="font-mono text-[12px] text-[#5C5852]">
          Retrieving cryptographic transcript from Cloud Firestore…
        </p>
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="max-w-[980px] mx-auto px-5 sm:px-8 py-16">
        <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-10 space-y-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#C83E2B]">
            Registry Lookup Error
          </p>
          <h1 className="font-display text-3xl text-[#181817]">Receipt Not Found</h1>
          <p className="text-[14px] text-[#5C5852]">{error}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              to="/verify"
              className="px-4 py-2 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px]"
            >
              Open Verifier
            </Link>
            <Link
              to="/workspace"
              className="px-4 py-2 text-[12px] font-medium border border-[#D6D1C7] text-[#181817] rounded-[2px]"
            >
              Back to Workspace
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isLiveEnclave = receipt.attestationMode === 'INTEL_TDX_ENCLAVE';
  const correctnessPct = Math.min(100, Math.round((receipt.scoreBreakdown.correctness / 50) * 100));
  const integrityPct = Math.min(100, Math.round((receipt.scoreBreakdown.processIntegrity / 25) * 100));
  const reasoningPct = Math.min(100, Math.round((receipt.scoreBreakdown.reasoning / 25) * 100));

  return (
    <div className="max-w-[980px] mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-6">
      {/* Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D6D1C7]">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to={`/verify?id=${encodeURIComponent(receipt.serialNumber)}`}
            className="px-4 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423]"
          >
            Verify Independently →
          </Link>
          <Link
            to="/campus-match"
            className="px-3.5 py-2 text-[12px] font-medium border border-[#1F513B] bg-[#EFF4F1] text-[#1F513B] rounded-[2px]"
          >
            Apply on Campus Match
          </Link>
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="px-3.5 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] cursor-pointer"
          >
            {copied ? 'Copied JSON' : 'Copy JSON'}
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="px-3.5 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] cursor-pointer"
          >
            Download .json
          </button>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="px-3.5 py-2 text-[12px] font-medium border border-[#181817] text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] cursor-pointer"
        >
          Print Transcript
        </button>
      </div>

      {/* Physical Transcript Certificate */}
      <article className="transcript-sheet border border-[#181817] rounded-[3px] p-7 sm:p-10 space-y-8">
        <header className="pb-6 border-b-[3px] border-double border-[#181817] flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div>
            <p className="font-mono text-[10px] tracking-[0.18em] uppercase text-[#5C5852]">
              SkillCheck Stackable Proof-of-Work Registry
            </p>
            <h1 className="font-display text-4xl sm:text-[44px] leading-[1.06] text-[#181817] mt-2">
              Stackable Proof-of-Work Transcript
            </h1>
            <p className="font-mono text-[12px] text-[#5C5852] mt-2 tabular-nums">
              Serial {receipt.serialNumber} · Issued {formatIssuedUtc(receipt.issuedAt)}
            </p>
          </div>

          <div className="stamp-seal border-2 border-[#1F513B] text-[#1F513B] px-3.5 py-2 rounded-[2px] font-mono text-[10px] font-semibold tracking-[0.14em] uppercase text-center shrink-0 self-start">
            <div>Attested</div>
            <div className="mt-0.5 text-[9px] tracking-[0.08em]">{receipt.attestationMode}</div>
          </div>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-12 gap-6 pb-7 border-b border-[#D6D1C7]">
          <div className="sm:col-span-8 space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#5C5852]">
              Candidate &amp; Evaluated Challenge
            </p>
            <h2 className="font-display text-3xl text-[#181817]">{receipt.studentName}</h2>
            <p className="text-[15px] font-medium text-[#181817]">{receipt.challengeTitle}</p>
            <p className="font-mono text-[11.5px] text-[#5C5852]">
              Domain: {receipt.domain} · Mode: {isLiveEnclave ? 'Live Intel TDX' : 'ECDSA P-256 Sandbox'}
            </p>
          </div>
          <div className="sm:col-span-4 sm:text-right flex sm:flex-col justify-between sm:justify-center items-baseline sm:items-end">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#5C5852]">
              Composite Score
            </p>
            <p className="font-mono text-5xl font-semibold text-[#181817] tabular-nums leading-none mt-1">
              {receipt.score}
              <span className="text-lg font-normal text-[#5C5852]">/100</span>
            </p>
          </div>
        </section>

        {/* Score Breakdown */}
        <section className="space-y-4 pb-7 border-b border-[#D6D1C7]">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
            Score Breakdown Ledger
          </h3>
          <div className="space-y-4">
            {[
              {
                label: receipt.checkType === 'case_and_video' ? 'Rubric Output Quality' : 'Code Correctness',
                value: receipt.scoreBreakdown.correctness,
                max: 50,
                pct: correctnessPct,
              },
              { label: 'Process Integrity', value: receipt.scoreBreakdown.processIntegrity, max: 25, pct: integrityPct },
              { label: 'Reasoning & Defense', value: receipt.scoreBreakdown.reasoning, max: 25, pct: reasoningPct },
            ].map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-[13.5px] font-medium text-[#181817]">{item.label}</span>
                  <span className="font-mono text-[13px] font-semibold text-[#181817] tabular-nums">
                    {item.value} / {item.max}
                  </span>
                </div>
                <div className="h-[3px] w-full bg-[#ECE8DF] overflow-hidden">
                  <div className="h-full bg-[#1F513B]" style={{ width: `${item.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
          {receipt.rubricSummary && (
            <p className="text-[13px] leading-relaxed text-[#181817] p-3.5 bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#5C5852] mr-2">
                Rubric Evaluation Summary:
              </span>
              {receipt.rubricSummary}
            </p>
          )}
        </section>

        {/* Video Walkthrough API Summary & Curveball Prompt (Zero-Leak: no raw video publicly) */}
        {(receipt.videoHashSha256 || receipt.apiVideoSummary || receipt.curveballQuestion) && (
          <section className="space-y-2.5 pb-7 border-b border-[#D6D1C7]">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
              Layer 3 · Defense Proof Summary (Zero-Leak Public View)
            </h3>
            {receipt.curveballQuestion && (
              <div className="p-4 border border-[#C83E2B]/35 bg-[#FBECE9]/35 rounded-[3px] space-y-1">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#C83E2B]">
                  Targeted Curveball Question
                </p>
                <p className="text-[13.5px] text-[#181817] leading-relaxed">
                  {receipt.curveballQuestion}
                </p>
              </div>
            )}
            <div className="p-4 border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] space-y-2">
              <p className="text-[13.5px] leading-relaxed text-[#181817]">
                {receipt.apiVideoSummary || 'No automated API summary recorded.'}
              </p>
              <p className="font-mono text-[11px] text-[#5C5852]">
                {receipt.videoReviewedByApi
                  ? `API Reviewed · Alignment Score: ${receipt.videoAlignmentScore ?? 'N/A'}/100`
                  : 'Raw video bytes are private and accessible only to authenticated owners and Human Reviewers.'}
              </p>
            </div>
          </section>
        )}

        {/* Process Playback Scrubber */}
        <section className="space-y-4 pb-7 border-b border-[#D6D1C7]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
              Process Playback Scrubber
            </h3>
            <span className="font-mono text-[11px] text-[#5C5852] tabular-nums">
              Step {safeStepIndex + 1} of {milestones.length} · Pastes: {receipt.pasteEvents ?? 0}
            </span>
          </div>
          <div className="border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] p-5 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#C83E2B]">
                {formatClock(currentMilestone.timestampSec)} · {currentMilestone.eventType.replace('_', ' ')}
              </p>
              <span className="font-mono text-[11.5px] text-[#181817] tabular-nums">
                Tests: {currentMilestone.testsPassed}/{currentMilestone.totalTests}
              </span>
            </div>
            <p className="text-[14px] text-[#181817]">{currentMilestone.summary}</p>
            <input
              type="range"
              min={0}
              max={Math.max(0, milestones.length - 1)}
              step={1}
              value={safeStepIndex}
              onChange={(e) => setStepIndex(Number(e.target.value))}
              className="w-full accent-[#C83E2B] cursor-pointer no-print"
            />
          </div>
        </section>

        {/* Zero-Leak Cryptographic Commitments */}
        <section className="space-y-4">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
            Zero-Leak Cryptographic Commitments
          </h3>
          <dl className="divide-y divide-[#D6D1C7] border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] text-[12px]">
            {[
              { label: 'codeHashSha256', value: receipt.codeHashSha256 },
              { label: 'telemetryHashSha256', value: receipt.telemetryHashSha256 },
              { label: 'explanationHashSha256', value: receipt.explanationHashSha256 },
              ...(receipt.curveballHashSha256
                ? [{ label: 'curveballHashSha256', value: receipt.curveballHashSha256 }]
                : []),
              ...(receipt.videoHashSha256
                ? [{ label: 'videoHashSha256', value: receipt.videoHashSha256 }]
                : []),
              ...(receipt.checkType
                ? [{ label: 'checkType', value: receipt.checkType }]
                : []),
              { label: 'enclaveProvider', value: receipt.enclaveProvider },
              { label: 'signatureHex (IEEE P1363)', value: truncateMiddle(receipt.signatureHex, 26, 20) },
            ].map((row) => (
              <div
                key={row.label}
                className="grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4 px-4 py-3 items-baseline"
              >
                <dt className="sm:col-span-4 font-mono text-[11px] text-[#5C5852]">{row.label}</dt>
                <dd className="sm:col-span-8 font-mono text-[11.5px] text-[#181817] break-all tabular-nums">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-[12.5px] italic text-[#5C5852]">
            This Stackable Proof-of-Work Transcript is a fair, tamper-evident snapshot of one completed task—never a single-test verdict on a candidate&apos;s career. Raw source submissions and video bytes are never exposed publicly.
          </p>
        </section>
      </article>
    </div>
  );
}
