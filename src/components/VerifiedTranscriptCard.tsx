import { Link } from 'react-router-dom';
import type { SkillReceipt } from '../types/skillcheck';

interface VerifiedTranscriptCardProps {
  receipt: SkillReceipt;
  source: 'firestore' | 'preview';
  showVerifyLink?: boolean;
}

function truncateHash(hash: string) {
  if (hash.length <= 20) return hash;
  return `${hash.slice(0, 14)}…${hash.slice(-8)}`;
}

function formatIssuedDate(iso: string) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function VerifiedTranscriptCard({
  receipt,
  source,
  showVerifyLink = true,
}: VerifiedTranscriptCardProps) {
  return (
    <article
      className="transcript-sheet border border-[#D6D1C7] rounded-[3px] p-6 sm:p-7 relative overflow-hidden"
      aria-label={`Verified Skill Transcript ${receipt.serialNumber}`}
    >
      {/* Top registry row */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#D6D1C7]">
        <div>
          <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#5C5852]">
            Verified Skill Transcript
          </p>
          <p className="font-mono text-sm font-semibold text-[#181817] mt-1 tabular-nums">
            {receipt.serialNumber}
          </p>
        </div>

        {/* Ink-stamp attestation seal */}
        <div
          className="stamp-seal border-2 border-[#1F513B] text-[#1F513B] px-2.5 py-1 rounded-[2px] font-mono text-[10px] font-semibold tracking-[0.16em] uppercase select-none shrink-0"
          aria-label="Attestation verified stamp"
        >
          Verified
        </div>
      </div>

      {/* Candidate & Challenge */}
      <div className="py-5 border-b border-[#D6D1C7]">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-2xl sm:text-[28px] leading-tight text-[#181817]">
            {receipt.studentName}
          </h2>
          <div className="text-right shrink-0">
            <span className="font-mono text-2xl font-semibold text-[#181817] tabular-nums">
              {receipt.score}
            </span>
            <span className="font-mono text-xs text-[#5C5852]">/100</span>
          </div>
        </div>
        <p className="text-sm font-medium text-[#181817] mt-2 leading-snug">
          {receipt.challengeTitle}
        </p>
        <p className="font-mono text-[11px] text-[#5C5852] mt-1.5">
          {receipt.domain} · {receipt.attestationMode}
        </p>
      </div>

      {/* Score Breakdown */}
      <dl className="grid grid-cols-3 divide-x divide-[#D6D1C7] py-4 border-b border-[#D6D1C7] text-center">
        <div className="px-2">
          <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5C5852]">
            Correctness
          </dt>
          <dd className="font-mono text-base font-semibold text-[#181817] mt-1 tabular-nums">
            {receipt.scoreBreakdown.correctness}
            <span className="text-[11px] font-normal text-[#5C5852]">/50</span>
          </dd>
        </div>
        <div className="px-2">
          <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5C5852]">
            Integrity
          </dt>
          <dd className="font-mono text-base font-semibold text-[#181817] mt-1 tabular-nums">
            {receipt.scoreBreakdown.processIntegrity}
            <span className="text-[11px] font-normal text-[#5C5852]">/25</span>
          </dd>
        </div>
        <div className="px-2">
          <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5C5852]">
            Reasoning
          </dt>
          <dd className="font-mono text-base font-semibold text-[#181817] mt-1 tabular-nums">
            {receipt.scoreBreakdown.reasoning}
            <span className="text-[11px] font-normal text-[#5C5852]">/25</span>
          </dd>
        </div>
      </dl>

      {/* Cryptographic hashes */}
      <div className="pt-4 space-y-2.5 text-[11px]">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono uppercase tracking-[0.08em] text-[#5C5852] shrink-0">
            Code SHA-256
          </span>
          <span
            className="font-mono text-[#181817] truncate tabular-nums"
            title={receipt.codeHashSha256}
          >
            {truncateHash(receipt.codeHashSha256)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono uppercase tracking-[0.08em] text-[#5C5852] shrink-0">
            Trace SHA-256
          </span>
          <span
            className="font-mono text-[#181817] truncate tabular-nums"
            title={receipt.telemetryHashSha256}
          >
            {truncateHash(receipt.telemetryHashSha256)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono uppercase tracking-[0.08em] text-[#5C5852] shrink-0">
            Signer
          </span>
          <span className="font-mono text-[#181817] truncate" title={receipt.enclaveProvider}>
            {receipt.enclaveProvider}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono uppercase tracking-[0.08em] text-[#5C5852] shrink-0">
            Issued
          </span>
          <span className="font-mono text-[#5C5852] tabular-nums">
            {formatIssuedDate(receipt.issuedAt)}
          </span>
        </div>
      </div>

      {/* Bottom meta row */}
      <div className="mt-5 pt-3.5 border-t border-[#D6D1C7] flex flex-wrap items-center justify-between gap-3 text-[11px]">
        <span className="font-mono text-[#5C5852]">
          {source === 'firestore' ? 'Source: Live Firestore' : 'Source: Signed Specimen'}
        </span>
        {showVerifyLink && (
          <div className="flex items-center gap-3.5 whitespace-nowrap">
            <Link
              to={`/receipt/${encodeURIComponent(receipt.serialNumber)}`}
              className="font-medium text-[#181817] underline underline-offset-4 hover:text-[#C83E2B] transition-colors"
            >
              Open Transcript
            </Link>
            <Link
              to={`/verify?id=${encodeURIComponent(receipt.serialNumber)}`}
              className="font-medium text-[#1F513B] underline underline-offset-4 hover:text-[#181817] transition-colors"
            >
              Verify
            </Link>
          </div>
        )}
      </div>
    </article>
  );
}
