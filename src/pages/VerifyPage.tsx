import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  verifyReceiptWithWebCrypto,
  type ReceiptVerificationSteps,
} from '../../shared/receiptCrypto';
import { BrandLogo } from '../components/BrandLogo';
import { useSession } from '../context/SessionContext';
import { getPinnedPublicKeyPem } from '../lib/signingKey';
import { fetchReceiptById } from '../services/firestoreService';
import type { SkillReceipt } from '../types/skillcheck';

type InputTab = 'lookup' | 'paste';

export function VerifyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { recentReceipts, userReceipts } = useSession();

  const initialId = searchParams.get('id') || '';

  const [tab, setTab] = useState<InputTab>('lookup');
  const [queryId, setQueryId] = useState(initialId);
  const [jsonText, setJsonText] = useState('');
  const [originalJsonText, setOriginalJsonText] = useState('');
  const [activeReceipt, setActiveReceipt] = useState<SkillReceipt | null>(null);
  const [verification, setVerification] = useState<ReceiptVerificationSteps | null>(null);
  const [isTampered, setIsTampered] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quickReceiptIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of userReceipts) ids.add(r.serialNumber);
    for (const r of recentReceipts) ids.add(r.serialNumber);
    return Array.from(ids).slice(0, 6);
  }, [userReceipts, recentReceipts]);

  const runVerificationOnJson = useCallback(async (rawJson: string) => {
    setError(null);
    try {
      const parsed = JSON.parse(rawJson) as Partial<SkillReceipt>;
      const result = await verifyReceiptWithWebCrypto(parsed, getPinnedPublicKeyPem());
      setActiveReceipt(parsed as SkillReceipt);
      setVerification(result);
    } catch (err) {
      setVerification(null);
      setActiveReceipt(null);
      setError(err instanceof Error ? err.message : 'Unable to parse credential JSON.');
    }
  }, []);

  const loadById = useCallback(
    async (idToLoad: string) => {
      const cleanId = idToLoad.trim();
      if (!cleanId) return;
      setLoading(true);
      setError(null);
      setIsTampered(false);

      try {
        const found = await fetchReceiptById(cleanId);
        if (!found) {
          setActiveReceipt(null);
          setVerification(null);
          setJsonText('');
          setOriginalJsonText('');
          setError(`No credential found in Cloud Firestore for "${cleanId}".`);
          return;
        }

        const formatted = JSON.stringify(found, null, 2);
        setJsonText(formatted);
        setOriginalJsonText(formatted);
        await runVerificationOnJson(formatted);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load credential.');
      } finally {
        setLoading(false);
      }
    },
    [runVerificationOnJson]
  );

  useEffect(() => {
    if (initialId) {
      void loadById(initialId);
    }
  }, [initialId, loadById]);

  const handleLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = queryId.trim();
    if (!cleaned) return;
    setSearchParams({ id: cleaned });
    void loadById(cleaned);
  };

  const handleVerifyPasted = () => {
    setIsTampered(false);
    if (!originalJsonText) {
      setOriginalJsonText(jsonText);
    }
    void runVerificationOnJson(jsonText);
  };

  const handleSimulateTampering = () => {
    setError(null);
    try {
      const parsed = JSON.parse(jsonText) as SkillReceipt;
      const bumped = Math.min(100, Number(parsed.score || 0) + 5);
      const tampered: SkillReceipt = {
        ...parsed,
        score: bumped === parsed.score ? parsed.score - 5 : bumped,
      };
      const tamperedJson = JSON.stringify(tampered, null, 2);
      setJsonText(tamperedJson);
      setIsTampered(true);
      void runVerificationOnJson(tamperedJson);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Load a valid credential JSON first.');
    }
  };

  const handleRestoreOriginal = () => {
    if (!originalJsonText) return;
    setJsonText(originalJsonText);
    setIsTampered(false);
    void runVerificationOnJson(originalJsonText);
  };

  const verdictValid = verification?.overallValid === true;

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-8">
      {/* Header */}
      <div className="pb-6 border-b border-white/[0.08]">
        <p className="text-[12px] font-medium text-[#C6FF4D]">
          Pinned Public Key Verification · WebCrypto ECDSA P-256
        </p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F5F5F5] mt-1.5">
          Verify a Skill Credential
        </h1>
        <p className="text-[14px] text-[#A4A8B0] mt-2 max-w-[68ch]">
          Verification runs locally in your browser using native WebCrypto (SHA-256 + ECDSA P-256) against the app&apos;s pinned server public key. Embedded receipt keys are never trusted.
        </p>
        {!getPinnedPublicKeyPem() && (
          <p className="mt-3 p-3 rounded-[8px] border border-amber-400/35 bg-amber-950/35 font-mono text-[11.5px] text-amber-200">
            Pinned public key (VITE_SIGNING_PUBLIC_KEY_B64) is not configured in this build — signatures cannot be trusted until set.
          </p>
        )}
      </div>

      {/* High-Contrast Verdict Seal Banner */}
      {verification && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-[12px] px-6 py-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 backdrop-blur-md ${
            verdictValid
              ? 'border-[#C6FF4D]/45 bg-[#C6FF4D]/[0.07]'
              : 'border-red-400/45 bg-red-950/45'
          }`}
        >
          <div className="flex items-start gap-4">
            <div
              className={`w-10 h-10 shrink-0 rounded-[8px] border flex items-center justify-center ${
                verdictValid
                  ? 'border-[#C6FF4D]/50 bg-[#C6FF4D]/15 text-[#C6FF4D]'
                  : 'border-red-400/50 bg-red-500/15 text-red-300'
              }`}
            >
              {verdictValid ? (
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              ) : (
                <ShieldAlert className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1">
              <p
                className={`font-mono text-[12px] font-semibold tracking-[0.08em] uppercase ${
                  verdictValid ? 'text-[#C6FF4D]' : 'text-red-300'
                }`}
              >
                {verdictValid ? 'Cryptographically Valid' : 'Tampered — Signature Mismatch'}
              </p>
              <p className="text-[13.5px] text-[#F5F5F5]/90">
                {verdictValid
                  ? `Credential ${activeReceipt?.serialNumber} passed structural, canonical payload, and pinned ECDSA P-256 server signature checks.`
                  : 'This payload failed verification against the pinned server public key. Any modified character or missing pinned key invalidates verification.'}
              </p>
            </div>
          </div>
          {activeReceipt?.serialNumber && (
            <Link
              to={`/receipt/${encodeURIComponent(activeReceipt.serialNumber)}`}
              className="px-4 py-2 text-[12px] font-medium border border-white/[0.16] bg-[#0B0D11]/85 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.3] whitespace-nowrap shrink-0"
            >
              Open Credential
            </Link>
          )}
        </div>
      )}

      {/* Zero-Leak Defense Commitments Card */}
      {activeReceipt &&
        (activeReceipt.videoHashSha256 ||
          activeReceipt.curveballHashSha256 ||
          activeReceipt.apiVideoSummary ||
          activeReceipt.checkType) && (
          <div className="glass-panel rounded-[10px] p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2">
                <BrandLogo iconOnly size={20} className="opacity-90" />
                <p className="text-[12px] font-semibold text-[#F5F5F5]">
                  Public Defense Commitments (Zero-Leak Record)
                </p>
              </div>
              {activeReceipt.serialNumber && (
                <span className="font-mono text-[10.5px] text-[#A4A8B0] tabular-nums shrink-0">
                  {activeReceipt.serialNumber}
                </span>
              )}
            </div>
            {activeReceipt.checkType && (
              <p className="font-mono text-[11.5px] text-[#A4A8B0]">
                checkType: <span className="text-[#F5F5F5]">{activeReceipt.checkType}</span>
                {(activeReceipt.testExecutionMode === 'SELF_RUN_UNVERIFIED' ||
                  activeReceipt.checkType === 'code_and_video') && (
                  <span className="ml-2 px-1.5 py-0.5 border border-amber-400/35 bg-amber-500/10 text-amber-200 rounded-[4px] text-[10px]">
                    Self-run (unverified)
                  </span>
                )}
              </p>
            )}
            {activeReceipt.curveballHashSha256 && (
              <p className="font-mono text-[11.5px] text-[#A4A8B0] break-all">
                curveballHashSha256: <span className="text-[#F5F5F5]">{activeReceipt.curveballHashSha256}</span>
              </p>
            )}
            {activeReceipt.videoHashSha256 && (
              <p className="font-mono text-[11.5px] text-[#A4A8B0] break-all">
                videoHashSha256: <span className="text-[#F5F5F5]">{activeReceipt.videoHashSha256}</span>
              </p>
            )}
            {activeReceipt.apiVideoSummary && (
              <p className="text-[13px] text-[#F5F5F5]/90 leading-relaxed pt-1">
                {activeReceipt.apiVideoSummary}
              </p>
            )}
          </div>
        )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column */}
        <div className="lg:col-span-5 space-y-6">
          <div className="border-b border-white/[0.08] flex gap-6 text-[13px] font-medium">
            <button
              type="button"
              onClick={() => setTab('lookup')}
              className={`pb-2.5 border-b-2 cursor-pointer transition-colors ${
                tab === 'lookup' ? 'text-[#F5F5F5] border-[#C6FF4D]' : 'text-[#A4A8B0] border-transparent hover:text-[#F5F5F5]'
              }`}
            >
              Lookup by Serial
            </button>
            <button
              type="button"
              onClick={() => setTab('paste')}
              className={`pb-2.5 border-b-2 cursor-pointer transition-colors ${
                tab === 'paste' ? 'text-[#F5F5F5] border-[#C6FF4D]' : 'text-[#A4A8B0] border-transparent hover:text-[#F5F5F5]'
              }`}
            >
              Paste JSON
            </button>
          </div>

          {tab === 'lookup' ? (
            <div className="space-y-4">
              <form onSubmit={handleLookupSubmit} className="space-y-2.5">
                <label htmlFor="receipt-id-input" className="block text-[12px] text-[#A4A8B0]">
                  Credential Serial Number
                </label>
                <div className="flex gap-2.5">
                  <input
                    id="receipt-id-input"
                    type="text"
                    value={queryId}
                    onChange={(e) => setQueryId(e.target.value)}
                    placeholder="SC-2026-..."
                    className="flex-1 px-3.5 py-2.5 font-mono text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5] focus:outline-none focus:border-[#C6FF4D]/50"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2.5 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] cursor-pointer disabled:opacity-60"
                  >
                    {loading ? 'Checking…' : 'Verify'}
                  </button>
                </div>
              </form>

              {quickReceiptIds.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#A4A8B0]">Recent Credentials</p>
                  <div className="flex flex-wrap gap-2">
                    {quickReceiptIds.map((qid) => (
                      <button
                        key={qid}
                        type="button"
                        onClick={() => {
                          setQueryId(qid);
                          setSearchParams({ id: qid });
                          void loadById(qid);
                        }}
                        className="px-2.5 py-1 font-mono text-[11px] border border-white/[0.1] bg-[#111318]/85 text-[#F5F5F5] rounded-[6px] hover:border-[#C6FF4D]/45 cursor-pointer"
                      >
                        {qid}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[13px] text-[#A4A8B0]">
                Paste any credential JSON payload in the inspector to the right, then run client-side WebCrypto verification.
              </p>
              <button
                type="button"
                onClick={handleVerifyPasted}
                className="px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] cursor-pointer"
              >
                Verify JSON in Inspector
              </button>
            </div>
          )}

          {error && (
            <div className="p-3.5 border border-red-500/35 bg-red-950/45 rounded-[8px] text-[12.5px] text-red-200">
              {error}
            </div>
          )}

          <div className="glass-panel rounded-[10px] divide-y divide-white/[0.08] overflow-hidden">
            <div className="px-4 py-3 text-[12px] font-semibold text-[#F5F5F5] bg-white/[0.02]">
              Verification Checklist
            </div>
            {verification ? (
              <>
                <div className="p-4 space-y-1">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span className="text-[#F5F5F5]">01 Structure &amp; SHA-256</span>
                    <span className={verification.structureValid ? 'text-emerald-300 font-semibold' : 'text-red-300 font-semibold'}>
                      {verification.structureValid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#A4A8B0]">{verification.structureDetail}</p>
                </div>
                <div className="p-4">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span className="text-[#F5F5F5]">02 Canonical Payload</span>
                    <span className={verification.canonicalReconstructed ? 'text-emerald-300 font-semibold' : 'text-red-300 font-semibold'}>
                      {verification.canonicalReconstructed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                </div>
                <div className="p-4 space-y-1">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span className="text-[#F5F5F5]">03 ECDSA P-256 Signature</span>
                    <span className={verification.signatureValid ? 'text-emerald-300 font-semibold' : 'text-red-300 font-semibold'}>
                      {verification.signatureValid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#A4A8B0]">{verification.signatureDetail}</p>
                </div>
                <div className="p-4">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span className="text-[#F5F5F5]">04 Verification Mode</span>
                    <span className="font-mono text-[10.5px] text-[#C6FF4D]">{verification.attestationMode}</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-4 text-[12.5px] text-[#A4A8B0]">
                Lookup a serial number or paste credential JSON to run every check locally in WebCrypto.
              </div>
            )}
          </div>
        </div>

        {/* Right Column: JSON Inspector */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSimulateTampering}
                disabled={!jsonText}
                className="px-3.5 py-2 text-[12px] font-medium border border-red-400/40 bg-red-500/12 text-red-200 rounded-[6px] hover:bg-red-500/20 cursor-pointer disabled:opacity-45"
              >
                Test Tamper Detection (+5 Score)
              </button>
              <button
                type="button"
                onClick={handleRestoreOriginal}
                disabled={!originalJsonText || (!isTampered && jsonText === originalJsonText)}
                className="px-3.5 py-2 text-[12px] font-medium border border-white/[0.14] bg-[#111318]/80 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.28] cursor-pointer disabled:opacity-45"
              >
                Restore Original
              </button>
            </div>
            <button
              type="button"
              onClick={() => void runVerificationOnJson(jsonText)}
              disabled={!jsonText}
              className="px-3.5 py-2 text-[12px] font-medium border border-white/[0.14] bg-[#111318]/80 text-[#F5F5F5] rounded-[6px] hover:border-[#C6FF4D]/45 cursor-pointer disabled:opacity-45"
            >
              Re-Verify JSON
            </button>
          </div>

          <div className="glass-panel rounded-[10px] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.02] flex justify-between font-mono text-[11px] text-[#A4A8B0]">
              <span>Credential JSON Payload</span>
              <span className={isTampered ? 'text-red-300' : 'text-[#C6FF4D]'}>
                {isTampered ? 'Modified Payload' : 'Zero-Leak Format'}
              </span>
            </div>
            <textarea
              rows={24}
              spellCheck={false}
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value);
                setIsTampered(e.target.value !== originalJsonText);
              }}
              className="w-full p-4 font-mono text-[11.5px] leading-[1.6] bg-[#0B0D11]/95 text-[#E6E9EF] focus:outline-none resize-y"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
