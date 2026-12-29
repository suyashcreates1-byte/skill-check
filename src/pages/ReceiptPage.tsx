import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSession } from '../context/SessionContext';
import { DEMO_RECEIPT_ID } from '../data/seedData';
import { fetchDemoReceiptFromServer, fetchReceiptById } from '../services/firestoreService';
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

const DEFAULT_MILESTONES: TelemetryMilestone[] = [
  {
    timestampSec: 0,
    eventType: 'start',
    testsPassed: 0,
    totalTests: 3,
    summary: 'Challenge session initialized',
  },
  {
    timestampSec: 45,
    eventType: 'submit',
    testsPassed: 3,
    totalTests: 3,
    summary: 'Submitted and sealed for attestation',
  },
];

export function ReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const { findLocalReceipt } = useSession();

  const [receipt, setReceipt] = useState<SkillReceipt | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    let active = true;
    const targetId = (id || DEMO_RECEIPT_ID).trim();

    (async () => {
      setLoading(true);
      setError(null);

      // 1. Local minted receipts (Instant Judge Mode or just-minted session receipt)
      const localMatch = findLocalReceipt(targetId);
      if (localMatch) {
        if (!active) return;
        setReceipt(localMatch);
        setSourceLabel('Session Receipt Store');
        setStepIndex(Math.max(0, (localMatch.processMilestones?.length || 1) - 1));
        setLoading(false);
        return;
      }

      // 2. Demo receipt signed live by server ECDSA P-256 keypair
      if (targetId === DEMO_RECEIPT_ID) {
        const serverDemo = await fetchDemoReceiptFromServer();
        if (serverDemo && active) {
          setReceipt(serverDemo);
          setSourceLabel('Signed Server Specimen');
          setStepIndex(Math.max(0, (serverDemo.processMilestones?.length || 1) - 1));
          setLoading(false);
          return;
        }
      }

      // 3. Public Firestore lookup
      try {
        const fsRes = await fetchReceiptById(targetId);
        if (!active) return;
        if (fsRes.receipt) {
          setReceipt(fsRes.receipt);
          setSourceLabel(
            fsRes.source === 'firestore' ? 'Cloud Firestore Ledger' : 'Seed Preview'
          );
          setStepIndex(Math.max(0, (fsRes.receipt.processMilestones?.length || 1) - 1));
        } else {
          setReceipt(null);
          setError(`No skill receipt found matching serial "${targetId}".`);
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
  }, [id, findLocalReceipt]);

  const milestones = useMemo<TelemetryMilestone[]>(() => {
    if (receipt?.processMilestones && receipt.processMilestones.length > 0) {
      return receipt.processMilestones;
    }
    return DEFAULT_MILESTONES;
  }, [receipt]);

  const safeStepIndex = Math.min(stepIndex, milestones.length - 1);
  const currentMilestone = milestones[safeStepIndex];

  const pasteEventsUpToStep = useMemo(() => {
    if (!receipt?.processMilestones?.length) {
      return receipt?.pasteEvents ?? 0;
    }
    const count = milestones
      .slice(0, safeStepIndex + 1)
      .filter((m) => m.eventType === 'paste').length;
    return count;
  }, [milestones, receipt, safeStepIndex]);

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
    const blob = new Blob([JSON.stringify(receipt, null, 2)], {
      type: 'application/json',
    });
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
          Retrieving cryptographic transcript…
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
      {/* Action Bar (hidden when printing) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D6D1C7]">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to={`/verify?id=${encodeURIComponent(receipt.serialNumber)}`}
            className="px-4 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors whitespace-nowrap"
          >
            Verify Independently →
          </Link>
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="px-3.5 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] transition-colors cursor-pointer"
          >
            {copied ? 'Copied JSON' : 'Copy Receipt JSON'}
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="px-3.5 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] transition-colors cursor-pointer"
          >
            Download .json
          </button>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="px-3.5 py-2 text-[12px] font-medium border border-[#181817] bg-transparent text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] transition-colors cursor-pointer"
        >
          Print Transcript
        </button>
      </div>

      {/* Physical University Transcript Certificate */}
      <article className="transcript-sheet border border-[#181817] rounded-[3px] p-7 sm:p-10 space-y-8">
        {/* Double-Hairline Institutional Header */}
        <header className="pb-6 border-b-[3px] border-double border-[#181817] flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div>
            <p className="font-mono text-[10px] tracking-[0.18em] uppercase text-[#5C5852]">
              SkillCheck Official Academic &amp; Cryptography Registry
            </p>
            <h1 className="font-display text-4xl sm:text-[44px] leading-[1.06] text-[#181817] mt-2">
              Verified Skill Transcript
            </h1>
            <p className="font-mono text-[12px] text-[#5C5852] mt-2 tabular-nums">
              Serial {receipt.serialNumber} · Issued {formatIssuedUtc(receipt.issuedAt)}
            </p>
          </div>

          {/* Forest Green Ink-Stamp Seal */}
          <div
            className="stamp-seal border-2 border-[#1F513B] text-[#1F513B] px-3.5 py-2 rounded-[2px] font-mono text-[10px] font-semibold tracking-[0.14em] uppercase text-center shrink-0 self-start"
            aria-label={`Attestation mode stamp ${receipt.attestationMode}`}
          >
            <div>Attested</div>
            <div className="mt-0.5 text-[9px] tracking-[0.08em]">
              {receipt.attestationMode}
            </div>
          </div>
        </header>

        {/* Honest Attestation Notice Strip */}
        <div
          className={`px-4 py-3 border rounded-[2px] text-[12.5px] leading-relaxed ${
            isLiveEnclave
              ? 'border-[#1F513B] bg-[#EFF4F1] text-[#181817]'
              : 'border-[#D6D1C7] bg-[#ECE8DF] text-[#181817]'
          }`}
        >
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] mr-2">
            {isLiveEnclave ? 'Live Intel TDX Enclave Mode' : 'Local Cryptographic Sandbox Mode'}
          </span>
          <span className="text-[#5C5852]">
            {isLiveEnclave
              ? 'Sealed inside a hardware-attested Confidential AI TEE enclave with zero source code retention.'
              : 'Signed with a real server-side ECDSA P-256 keypair (SHA-256, IEEE P1363) so verification is mathematically authentic. Live Intel TDX hardware quoting activates when TEE_API_KEY and TEE_ENDPOINT_URL are configured.'}
          </span>
        </div>

        {/* Candidate & Challenge Summary */}
        <section className="grid grid-cols-1 sm:grid-cols-12 gap-6 pb-7 border-b border-[#D6D1C7]">
          <div className="sm:col-span-8 space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#5C5852]">
              Candidate &amp; Evaluated Challenge
            </p>
            <h2 className="font-display text-3xl text-[#181817]">{receipt.studentName}</h2>
            <p className="text-[15px] font-medium text-[#181817]">{receipt.challengeTitle}</p>
            <p className="font-mono text-[11.5px] text-[#5C5852]">
              Domain: {receipt.domain} · ID: {receipt.challengeId} · Source: {sourceLabel}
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

        {/* Score Breakdown Ledger */}
        <section className="space-y-4 pb-7 border-b border-[#D6D1C7]">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
            Score Breakdown Ledger
          </h3>

          <div className="space-y-4">
            {[
              {
                label: 'Code Correctness',
                value: receipt.scoreBreakdown.correctness,
                max: 50,
                pct: correctnessPct,
              },
              {
                label: 'Process Integrity',
                value: receipt.scoreBreakdown.processIntegrity,
                max: 25,
                pct: integrityPct,
              },
              {
                label: 'Reasoning Clarity',
                value: receipt.scoreBreakdown.reasoning,
                max: 25,
                pct: reasoningPct,
              },
            ].map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-[13.5px] font-medium text-[#181817]">
                    {item.label}
                  </span>
                  <span className="font-mono text-[13px] font-semibold text-[#181817] tabular-nums">
                    {item.value} / {item.max}
                  </span>
                </div>
                <div className="h-[3px] w-full bg-[#ECE8DF] overflow-hidden">
                  <div
                    className="h-full bg-[#1F513B] transition-all duration-200"
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Interactive "How I Solved It" Process Playback Scrubber */}
        <section className="space-y-4 pb-7 border-b border-[#D6D1C7]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
              How I Solved It · Process Playback Scrubber
            </h3>
            <span className="font-mono text-[11px] text-[#5C5852] tabular-nums">
              Step {safeStepIndex + 1} of {milestones.length} · Total Pastes: {receipt.pasteEvents ?? 0}
            </span>
          </div>

          <div className="border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] p-5 space-y-4">
            {/* Step detail */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#D6D1C7]">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#C83E2B]">
                  {formatClock(currentMilestone.timestampSec)} · {currentMilestone.eventType.replace('_', ' ')}
                </p>
                <p className="text-[14px] text-[#181817] mt-1">{currentMilestone.summary}</p>
              </div>
              <div className="flex items-center gap-5 font-mono text-[11.5px] text-[#181817] shrink-0 tabular-nums">
                <span>
                  Tests: {currentMilestone.testsPassed}/{currentMilestone.totalTests}
                </span>
                <span>Pastes so far: {pasteEventsUpToStep}</span>
              </div>
            </div>

            {/* Range scrubber */}
            <div className="no-print space-y-2.5">
              <input
                type="range"
                aria-label="Scrub through problem-solving milestones"
                min={0}
                max={Math.max(0, milestones.length - 1)}
                step={1}
                value={safeStepIndex}
                onChange={(e) => setStepIndex(Number(e.target.value))}
                className="w-full accent-[#C83E2B] cursor-pointer"
              />
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  disabled={safeStepIndex === 0}
                  className="px-3 py-1 text-[11.5px] font-mono border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] disabled:opacity-40 cursor-pointer"
                >
                  ← Prev Step
                </button>
                <div className="hidden sm:flex items-center gap-2 font-mono text-[10px] text-[#5C5852]">
                  {milestones.map((m, idx) => (
                    <button
                      key={`${m.eventType}-${m.timestampSec}-${idx}`}
                      type="button"
                      onClick={() => setStepIndex(idx)}
                      className={`px-1.5 py-0.5 rounded-[2px] cursor-pointer ${
                        idx === safeStepIndex
                          ? 'bg-[#181817] text-[#F6F4EF]'
                          : 'hover:bg-[#ECE8DF]'
                      }`}
                    >
                      {formatClock(m.timestampSec)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(milestones.length - 1, i + 1))}
                  disabled={safeStepIndex >= milestones.length - 1}
                  className="px-3 py-1 text-[11.5px] font-mono border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] disabled:opacity-40 cursor-pointer"
                >
                  Next Step →
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Zero-Leak Cryptographic Commitments Table */}
        <section className="space-y-4">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
            Zero-Leak Cryptographic Commitments
          </h3>
          <dl className="divide-y divide-[#D6D1C7] border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] text-[12px]">
            {[
              { label: 'codeHashSha256', value: receipt.codeHashSha256 },
              { label: 'telemetryHashSha256', value: receipt.telemetryHashSha256 },
              { label: 'explanationHashSha256', value: receipt.explanationHashSha256 },
              { label: 'enclaveProvider', value: receipt.enclaveProvider },
              { label: 'attestationQuote', value: truncateMiddle(receipt.attestationQuote, 36, 18) },
              { label: 'signatureHex (IEEE P1363)', value: truncateMiddle(receipt.signatureHex, 26, 20) },
            ].map((row) => (
              <div
                key={row.label}
                className="grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4 px-4 py-3 items-baseline"
              >
                <dt className="sm:col-span-4 font-mono text-[11px] text-[#5C5852]">
                  {row.label}
                </dt>
                <dd className="sm:col-span-8 font-mono text-[11.5px] text-[#181817] break-all tabular-nums">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>

          <p className="text-[12.5px] italic text-[#5C5852] pt-1">
            Student source code was discarded after hashing and is not stored on this public credential.
          </p>
        </section>
      </article>
    </div>
  );
}
