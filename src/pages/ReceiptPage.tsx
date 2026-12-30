import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Copy, Download, Printer, ShieldAlert, ShieldCheck } from 'lucide-react';
import { verifyReceiptWithWebCrypto } from '../../shared/receiptCrypto';
import { BrandLogo } from '../components/BrandLogo';
import { getPinnedPublicKeyPem } from '../lib/signingKey';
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

function truncateMiddle(value: string, lead = 22, tail = 16) {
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
  const [signatureVerified, setSignatureVerified] = useState<boolean | null>(null);
  const [signatureNote, setSignatureNote] = useState<string>('');

  useEffect(() => {
    let active = true;
    const targetId = (id || '').trim();
    if (!targetId) {
      setError('No credential serial number provided.');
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
          const check = await verifyReceiptWithWebCrypto(found, getPinnedPublicKeyPem());
          if (active) {
            setSignatureVerified(check.overallValid);
            setSignatureNote(check.signatureDetail);
          }
        } else {
          setReceipt(null);
          setSignatureVerified(null);
          setSignatureNote('');
          setError(`No skill credential found in Cloud Firestore matching "${targetId}".`);
        }
      } catch (err) {
        if (!active) return;
        setReceipt(null);
        setError(err instanceof Error ? err.message : 'Unable to fetch credential record.');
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
        <p className="font-mono text-[12px] text-[#A4A8B0]">
          Retrieving cryptographic credential…
        </p>
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="max-w-[980px] mx-auto px-5 sm:px-8 py-16">
        <div className="glass-panel rounded-[12px] p-10 space-y-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-red-400">
            Lookup Error
          </p>
          <h1 className="text-3xl font-semibold tracking-[-0.025em] text-[#F5F5F5]">
            Credential Not Found
          </h1>
          <p className="text-[14px] text-[#A4A8B0]">{error}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              to="/verify"
              className="px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px]"
            >
              Open Verifier
            </Link>
            <Link
              to="/workspace"
              className="px-4 py-2 text-[12px] font-medium border border-white/[0.14] text-[#F5F5F5] rounded-[6px]"
            >
              Back to Workspace
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isSelfRunCode =
    receipt.testExecutionMode === 'SELF_RUN_UNVERIFIED' ||
    receipt.checkType === 'code_and_video';
  const correctnessPct = Math.min(100, Math.round((receipt.scoreBreakdown.correctness / 50) * 100));
  const integrityPct = Math.min(100, Math.round((receipt.scoreBreakdown.processIntegrity / 25) * 100));
  const reasoningPct = Math.min(100, Math.round((receipt.scoreBreakdown.reasoning / 25) * 100));

  return (
    <div className="max-w-[980px] mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-6">
      {/* Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to={`/verify?id=${encodeURIComponent(receipt.serialNumber)}`}
            className="px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] transition-colors"
          >
            Verify Independently
          </Link>
          <Link
            to="/campus-match"
            className="px-3.5 py-2 text-[12px] font-medium border border-emerald-400/35 bg-emerald-500/10 text-emerald-300 rounded-[6px] hover:bg-emerald-500/15 transition-colors"
          >
            Apply with Credential
          </Link>
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium border border-white/[0.12] bg-[#111318]/80 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.26] cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#C6FF4D]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>{copied ? 'Copied JSON' : 'Copy JSON'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium border border-white/[0.12] bg-[#111318]/80 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.26] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-medium border border-white/[0.12] bg-[#111318]/80 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.26] cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Print</span>
        </button>
      </div>

      {/* Official Shareable Digital Credential */}
      <article className="credential-sheet relative overflow-hidden rounded-[14px] p-7 sm:p-10 space-y-8">
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute -right-10 -top-10 opacity-[0.045] no-print"
        >
          <BrandLogo iconOnly size={220} />
        </div>

        <header className="relative z-10 pb-7 border-b border-white/[0.1] flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-[12px] font-medium text-[#C6FF4D]">
              <BrandLogo iconOnly size={20} />
              <span>SkillCheck Official Digital Credential</span>
            </div>
            <h1 className="text-3xl sm:text-[42px] font-semibold tracking-[-0.03em] leading-[1.05] text-[#F5F5F5]">
              Proof-of-Work Transcript
            </h1>
            <p className="font-mono text-[12px] text-[#A4A8B0] tabular-nums">
              {receipt.serialNumber} · Issued {formatIssuedUtc(receipt.issuedAt)}
            </p>
          </div>

          <div
            className={`crypto-seal inline-flex items-center gap-2.5 px-4 py-2.5 rounded-[8px] shrink-0 self-start ${
              signatureVerified
                ? 'bg-[#C6FF4D]/12 text-[#C6FF4D]'
                : 'bg-amber-500/12 text-amber-200 border border-amber-400/35'
            }`}
            title={signatureNote || 'Checking pinned public key signature'}
          >
            {signatureVerified ? (
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            )}
            <div className="font-mono leading-tight">
              <div className="text-[11px] font-semibold uppercase tracking-[0.08em]">
                {signatureVerified === null
                  ? 'Checking Signature…'
                  : signatureVerified
                    ? 'ECDSA P-256 Verified'
                    : 'Unverified Signature'}
              </div>
              <div
                className={`text-[10px] mt-0.5 ${
                  signatureVerified ? 'text-[#C6FF4D]/80' : 'text-amber-200/80'
                }`}
              >
                {signatureVerified
                  ? 'Pinned Public Key Verification'
                  : 'Signed Assessment Receipt'}
              </div>
            </div>
          </div>
        </header>

        {/* Metadata Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-12 gap-6 pb-7 border-b border-white/[0.08]">
          <div className="sm:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <p className="text-[11px] text-[#A4A8B0]">Credential Holder</p>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#F5F5F5] mt-1">
                {receipt.studentName}
              </h2>
            </div>
            <div>
              <p className="text-[11px] text-[#A4A8B0]">Track &amp; Verification Mode</p>
              <p className="text-[14px] font-medium text-[#F5F5F5] mt-1.5">
                {receipt.domain} ·{' '}
                {receipt.checkType === 'case_and_video'
                  ? 'Case Brief (Rubric Graded)'
                  : 'Browser-Run Tests (Self-run, unverified)'}
              </p>
              <p className="font-mono text-[11px] text-[#A4A8B0] mt-0.5">
                Server-Signed Integrity Check
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] text-[#A4A8B0]">Evaluated Challenge</p>
              <p className="text-[16px] font-medium text-[#F5F5F5] mt-1">
                {receipt.challengeTitle}
              </p>
            </div>
          </div>

          <div className="sm:col-span-4 rounded-[10px] border border-white/[0.08] bg-[#0B0D11]/85 p-5 flex sm:flex-col justify-between sm:justify-center items-baseline sm:items-end">
            <p className="text-[11px] text-[#A4A8B0]">Composite Score</p>
            <p className="font-mono text-5xl font-semibold text-[#C6FF4D] tabular-nums leading-none mt-2">
              {receipt.score}
              <span className="text-lg font-normal text-[#A4A8B0]">/100</span>
            </p>
          </div>
        </section>

        {/* Score Breakdown */}
        <section className="space-y-4 pb-7 border-b border-white/[0.08]">
          <h3 className="text-[13px] font-semibold text-[#F5F5F5]">Score Breakdown</h3>
          <div className="space-y-4">
            {[
              {
                label:
                  receipt.checkType === 'case_and_video'
                    ? 'Rubric Output Quality'
                    : 'Code Correctness (Self-run, unverified)',
                value: receipt.scoreBreakdown.correctness,
                max: 50,
                pct: correctnessPct,
              },
              { label: 'Process Integrity', value: receipt.scoreBreakdown.processIntegrity, max: 25, pct: integrityPct },
              { label: 'Reasoning & Defense', value: receipt.scoreBreakdown.reasoning, max: 25, pct: reasoningPct },
            ].map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-[13px] text-[#F5F5F5]">{item.label}</span>
                  <span className="font-mono text-[12.5px] font-semibold text-[#F5F5F5] tabular-nums">
                    {item.value} / {item.max}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-white/[0.07] rounded-full overflow-hidden">
                  <div className="h-full bg-[#C6FF4D] rounded-full" style={{ width: `${item.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
          {receipt.rubricSummary && (
            <p className="text-[13px] leading-relaxed text-[#A4A8B0] p-4 bg-[#0B0D11]/85 border border-white/[0.08] rounded-[8px]">
              <span className="text-[#F5F5F5] font-medium mr-2">Evaluation Summary:</span>
              {receipt.rubricSummary}
            </p>
          )}
        </section>

        {/* Defense Proof Summary */}
        {(receipt.videoHashSha256 || receipt.apiVideoSummary || receipt.curveballQuestion) && (
          <section className="space-y-3 pb-7 border-b border-white/[0.08]">
            <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
              Defense Proof Summary (Zero-Leak Public View)
            </h3>
            {receipt.curveballQuestion && (
              <div className="p-4 border border-[#C6FF4D]/25 bg-[#C6FF4D]/[0.05] rounded-[8px] space-y-1">
                <p className="font-mono text-[10.5px] font-medium text-[#C6FF4D]">
                  Targeted Follow-Up Question
                </p>
                <p className="text-[13.5px] text-[#F5F5F5] leading-relaxed">
                  {receipt.curveballQuestion}
                </p>
              </div>
            )}
            <div className="p-4 border border-white/[0.08] bg-[#0B0D11]/85 rounded-[8px] space-y-2">
              <p className="text-[13px] leading-relaxed text-[#F5F5F5]/90">
                {receipt.apiVideoSummary || 'No automated video summary recorded.'}
              </p>
              <p className="font-mono text-[11px] text-[#A4A8B0]">
                {receipt.videoReviewedByApi
                  ? `Reviewed by API · Alignment Score: ${receipt.videoAlignmentScore ?? 'N/A'}/100`
                  : 'Raw video bytes are private and accessible only to the owner and authorized reviewers.'}
              </p>
            </div>
          </section>
        )}

        {/* Process Playback Scrubber */}
        <section className="space-y-4 pb-7 border-b border-white/[0.08]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
              Process Playback Scrubber
            </h3>
            <span className="font-mono text-[11px] text-[#A4A8B0] tabular-nums">
              Step {safeStepIndex + 1} of {milestones.length} · Pastes: {receipt.pasteEvents ?? 0}
            </span>
          </div>
          <div className="border border-white/[0.08] bg-[#0B0D11]/85 rounded-[8px] p-5 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-mono text-[11px] font-medium text-[#C6FF4D] uppercase">
                {formatClock(currentMilestone.timestampSec)} · {currentMilestone.eventType.replace('_', ' ')}
              </p>
              <span className="font-mono text-[11.5px] text-[#F5F5F5] tabular-nums">
                Tests: {currentMilestone.testsPassed}/{currentMilestone.totalTests}
              </span>
            </div>
            <p className="text-[13.5px] text-[#F5F5F5]">{currentMilestone.summary}</p>
            <input
              type="range"
              min={0}
              max={Math.max(0, milestones.length - 1)}
              step={1}
              value={safeStepIndex}
              onChange={(e) => setStepIndex(Number(e.target.value))}
              className="w-full accent-[#C6FF4D] cursor-pointer no-print"
            />
          </div>
        </section>

        {/* Cryptographic Commitments */}
        <section className="space-y-4">
          <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
            Cryptographic SHA-256 Commitments
          </h3>
          <dl className="divide-y divide-white/[0.06] border border-white/[0.08] bg-[#0B0D11]/90 rounded-[8px] text-[12px] overflow-hidden">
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
              ...(isSelfRunCode
                ? [{ label: 'testExecutionMode', value: 'Self-run (unverified)' }]
                : []),
              { label: 'Signing Key', value: receipt.enclaveProvider },
              { label: 'signatureHex (IEEE P1363)', value: truncateMiddle(receipt.signatureHex, 26, 20) },
            ].map((row) => (
              <div
                key={row.label}
                className="grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4 px-4 py-3 items-baseline"
              >
                <dt className="sm:col-span-4 font-mono text-[11px] text-[#A4A8B0]">{row.label}</dt>
                <dd className="sm:col-span-8 font-mono text-[11.5px] text-[#F5F5F5] break-all tabular-nums">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-[12px] text-[#A4A8B0]">
            Raw source submissions and video bytes are never exposed publicly. Any single-bit modification invalidates the ECDSA P-256 signature.
          </p>
        </section>
      </article>
    </div>
  );
}
