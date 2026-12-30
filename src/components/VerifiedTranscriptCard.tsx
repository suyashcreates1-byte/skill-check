import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { SkillReceipt } from '../types/skillcheck';

interface VerifiedTranscriptCardProps {
  receipt: SkillReceipt;
  source: 'firestore' | 'preview';
  showVerifyLink?: boolean;
}

function truncateHash(hash: string) {
  if (hash.length <= 22) return hash;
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
      className="credential-sheet rounded-[12px] p-6 sm:p-7 relative overflow-hidden"
      aria-label={`Verified Skill Credential ${receipt.serialNumber}`}
    >
      {/* Top registry row */}
      <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo iconOnly size={24} className="opacity-90" />
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#A4A8B0]">
              Verified Skill Credential
            </p>
            <p className="font-mono text-[13px] font-medium text-[#F5F5F5] mt-0.5 tabular-nums truncate">
              {receipt.serialNumber}
            </p>
          </div>
        </div>

        {/* High-contrast ECDSA P-256 Signature Seal */}
        <div
          className="crypto-seal inline-flex items-center gap-1.5 bg-[#C6FF4D]/12 text-[#C6FF4D] px-2.5 py-1 rounded-[6px] font-mono text-[10.5px] font-semibold tracking-[0.06em] uppercase select-none shrink-0"
          aria-label="ECDSA P-256 signed receipt badge"
        >
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Signed</span>
        </div>
      </div>

      {/* Candidate & Challenge */}
      <div className="py-5 border-b border-white/[0.08]">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] leading-tight text-[#F5F5F5]">
            {receipt.studentName}
          </h2>
          <div className="text-right shrink-0">
            <span className="font-mono text-2xl font-semibold text-[#C6FF4D] tabular-nums">
              {receipt.score}
            </span>
            <span className="font-mono text-xs text-[#A4A8B0]">/100</span>
          </div>
        </div>
        <p className="text-[14px] font-medium text-[#F5F5F5]/90 mt-2 leading-snug">
          {receipt.challengeTitle}
        </p>
        <p className="text-[12px] text-[#A4A8B0] mt-1.5">
          {receipt.domain} · ECDSA P-256 Server Signature
          {receipt.testExecutionMode === 'SELF_RUN_UNVERIFIED' ? ' · Self-run (unverified)' : ''}
        </p>
      </div>

      {/* Score Breakdown Grid */}
      <dl className="grid grid-cols-3 divide-x divide-white/[0.08] py-4 border-b border-white/[0.08] text-center">
        <div className="px-2">
          <dt className="text-[11px] text-[#A4A8B0]">Correctness</dt>
          <dd className="font-mono text-[15px] font-semibold text-[#F5F5F5] mt-1 tabular-nums">
            {receipt.scoreBreakdown.correctness}
            <span className="text-[11px] font-normal text-[#A4A8B0]">/50</span>
          </dd>
        </div>
        <div className="px-2">
          <dt className="text-[11px] text-[#A4A8B0]">Integrity</dt>
          <dd className="font-mono text-[15px] font-semibold text-[#F5F5F5] mt-1 tabular-nums">
            {receipt.scoreBreakdown.processIntegrity}
            <span className="text-[11px] font-normal text-[#A4A8B0]">/25</span>
          </dd>
        </div>
        <div className="px-2">
          <dt className="text-[11px] text-[#A4A8B0]">Reasoning</dt>
          <dd className="font-mono text-[15px] font-semibold text-[#F5F5F5] mt-1 tabular-nums">
            {receipt.scoreBreakdown.reasoning}
            <span className="text-[11px] font-normal text-[#A4A8B0]">/25</span>
          </dd>
        </div>
      </dl>

      {/* Monospace Cryptographic Commitments */}
      <div className="pt-4 space-y-2.5 text-[11.5px]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#A4A8B0] shrink-0">Artifact SHA-256</span>
          <span
            className="font-mono text-[#F5F5F5] truncate tabular-nums"
            title={receipt.codeHashSha256}
          >
            {truncateHash(receipt.codeHashSha256)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#A4A8B0] shrink-0">Trace SHA-256</span>
          <span
            className="font-mono text-[#F5F5F5] truncate tabular-nums"
            title={receipt.telemetryHashSha256}
          >
            {truncateHash(receipt.telemetryHashSha256)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#A4A8B0] shrink-0">Curve / Signer</span>
          <span className="font-mono text-[#F5F5F5] truncate" title={receipt.enclaveProvider}>
            {receipt.enclaveProvider}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#A4A8B0] shrink-0">Issued</span>
          <span className="font-mono text-[#A4A8B0] tabular-nums">
            {formatIssuedDate(receipt.issuedAt)}
          </span>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="mt-5 pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-[12px]">
        <span className="text-[#A4A8B0]">
          {source === 'firestore' ? 'Signed Ledger Record' : 'Signed Credential'}
        </span>
        {showVerifyLink && (
          <div className="flex items-center gap-4 whitespace-nowrap">
            <Link
              to={`/receipt/${encodeURIComponent(receipt.serialNumber)}`}
              className="font-medium text-[#F5F5F5] hover:text-[#C6FF4D] transition-colors"
            >
              Open Credential
            </Link>
            <Link
              to={`/verify?id=${encodeURIComponent(receipt.serialNumber)}`}
              className="font-medium text-[#C6FF4D] hover:underline underline-offset-4"
            >
              Verify
            </Link>
          </div>
        )}
      </div>
    </article>
  );
}
