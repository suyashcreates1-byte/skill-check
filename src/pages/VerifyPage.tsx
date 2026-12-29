import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  verifyReceiptWithWebCrypto,
  type ReceiptVerificationSteps,
} from '../../shared/receiptCrypto';
import { useSession } from '../context/SessionContext';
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
      const result = await verifyReceiptWithWebCrypto(parsed);
      setActiveReceipt(parsed as SkillReceipt);
      setVerification(result);
    } catch (err) {
      setVerification(null);
      setActiveReceipt(null);
      setError(err instanceof Error ? err.message : 'Unable to parse receipt JSON.');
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
          setError(`No receipt found in Cloud Firestore for "${cleanId}".`);
          return;
        }

        const formatted = JSON.stringify(found, null, 2);
        setJsonText(formatted);
        setOriginalJsonText(formatted);
        await runVerificationOnJson(formatted);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load receipt.');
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
      setError(err instanceof Error ? err.message : 'Load a valid receipt JSON first.');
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
      <div className="pb-6 border-b border-[#D6D1C7]">
        <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
          Standalone Zero-Trust Verifier · WebCrypto ECDSA P-256
        </p>
        <h1 className="font-display text-4xl text-[#181817] mt-1.5">
          Verify a Proof-of-Work Transcript
        </h1>
        <p className="text-[14.5px] text-[#5C5852] mt-2 max-w-[68ch]">
          Verification runs entirely inside your browser using native WebCrypto (SHA-256 + ECDSA P-256) against the canonical zero-leak payload of this Stackable Proof-of-Work Transcript. Only hashes and summaries appear publicly—raw submissions and raw video remain strictly private.
        </p>
      </div>

      {/* Verdict Banner */}
      {verification && (
        <div
          role="status"
          aria-live="polite"
          className={`border-2 rounded-[3px] px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            verdictValid ? 'border-[#1F513B] bg-[#EFF4F1]' : 'border-[#C83E2B] bg-[#FBECE9]'
          }`}
        >
          <div className="space-y-1">
            <p
              className={`font-mono text-[12px] sm:text-[13px] font-semibold tracking-[0.14em] uppercase ${
                verdictValid ? 'text-[#1F513B]' : 'text-[#C83E2B]'
              }`}
            >
              {verdictValid ? 'CRYPTOGRAPHICALLY VALID' : 'TAMPERED — SIGNATURE MISMATCH'}
            </p>
            <p className="text-[13.5px] text-[#181817]">
              {verdictValid
                ? `Receipt ${activeReceipt?.serialNumber} passed every structural, canonical payload, and WebCrypto ECDSA P-256 signature check.`
                : 'This payload does not match its cryptographic signature. Even a single modified character or score bump breaks verification.'}
            </p>
          </div>
          {activeReceipt?.serialNumber && (
            <Link
              to={`/receipt/${encodeURIComponent(activeReceipt.serialNumber)}`}
              className="px-4 py-2 text-[12px] font-medium border border-[#181817] bg-[#F6F4EF] text-[#181817] rounded-[2px] whitespace-nowrap shrink-0"
            >
              Open Transcript →
            </Link>
          )}
        </div>
      )}

      {/* Zero-Leak Defense Proof Summary Card */}
      {activeReceipt &&
        (activeReceipt.videoHashSha256 ||
          activeReceipt.curveballHashSha256 ||
          activeReceipt.apiVideoSummary ||
          activeReceipt.checkType) && (
          <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-5 space-y-2">
            <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#5C5852]">
              Zero-Leak Defense Evidence Record (Public View)
            </p>
            {activeReceipt.checkType && (
              <p className="font-mono text-[11.5px] text-[#181817]">
                checkType: {activeReceipt.checkType}
              </p>
            )}
            {activeReceipt.curveballHashSha256 && (
              <p className="font-mono text-[11.5px] text-[#181817] break-all">
                curveballHashSha256: {activeReceipt.curveballHashSha256}
              </p>
            )}
            {activeReceipt.videoHashSha256 && (
              <p className="font-mono text-[11.5px] text-[#181817] break-all">
                videoHashSha256: {activeReceipt.videoHashSha256}
              </p>
            )}
            {activeReceipt.apiVideoSummary && (
              <p className="text-[13.5px] text-[#181817] leading-relaxed">
                {activeReceipt.apiVideoSummary}
              </p>
            )}
            <p className="font-mono text-[10.5px] text-[#5C5852]">
              Raw video playback is restricted to authenticated owners and Human Reviewers on /review.
            </p>
          </div>
        )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Left Column */}
        <div className="lg:col-span-5 space-y-8">
          <div className="border-b border-[#D6D1C7] flex gap-6 text-[13px] font-medium">
            <button
              type="button"
              onClick={() => setTab('lookup')}
              className={`pb-2.5 border-b-2 cursor-pointer ${
                tab === 'lookup' ? 'text-[#181817] border-[#C83E2B]' : 'text-[#5C5852] border-transparent'
              }`}
            >
              Lookup by Serial Number
            </button>
            <button
              type="button"
              onClick={() => setTab('paste')}
              className={`pb-2.5 border-b-2 cursor-pointer ${
                tab === 'paste' ? 'text-[#181817] border-[#C83E2B]' : 'text-[#5C5852] border-transparent'
              }`}
            >
              Paste Raw Receipt JSON
            </button>
          </div>

          {tab === 'lookup' ? (
            <div className="space-y-4">
              <form onSubmit={handleLookupSubmit} className="space-y-2.5">
                <label htmlFor="receipt-id-input" className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]">
                  Serial Number
                </label>
                <div className="flex gap-2.5">
                  <input
                    id="receipt-id-input"
                    type="text"
                    value={queryId}
                    onChange={(e) => setQueryId(e.target.value)}
                    placeholder="SC-2026-..."
                    className="flex-1 px-3.5 py-2.5 font-mono text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2.5 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] cursor-pointer disabled:opacity-60"
                  >
                    {loading ? 'Verifying…' : 'Verify'}
                  </button>
                </div>
              </form>

              {quickReceiptIds.length > 0 && (
                <div className="space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#5C5852]">
                    Recent Firestore Receipts
                  </p>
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
                        className="px-2.5 py-1 font-mono text-[11px] border border-[#D6D1C7] bg-[#FBFAF6] rounded-[2px] hover:border-[#181817] cursor-pointer"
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
              <p className="text-[13px] text-[#5C5852]">
                Paste any receipt JSON payload in the inspector to the right, then run client-side WebCrypto verification.
              </p>
              <button
                type="button"
                onClick={handleVerifyPasted}
                className="px-4 py-2 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] cursor-pointer"
              >
                Verify JSON in Inspector
              </button>
            </div>
          )}

          {error && (
            <div className="p-3.5 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] text-[12.5px] text-[#7E2317]">
              {error}
            </div>
          )}

          <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] divide-y divide-[#D6D1C7]">
            <div className="px-4 py-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#5C5852]">
              Verification Ledger
            </div>
            {verification ? (
              <>
                <div className="p-4 space-y-1">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span>01 Structure &amp; SHA-256 Hashes</span>
                    <span className={verification.structureValid ? 'text-[#1F513B] font-semibold' : 'text-[#C83E2B] font-semibold'}>
                      {verification.structureValid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#5C5852]">{verification.structureDetail}</p>
                </div>
                <div className="p-4 space-y-1">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span>02 Canonical Payload Rebuilt</span>
                    <span className={verification.canonicalReconstructed ? 'text-[#1F513B] font-semibold' : 'text-[#C83E2B] font-semibold'}>
                      {verification.canonicalReconstructed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                </div>
                <div className="p-4 space-y-1">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span>03 ECDSA P-256 Signature</span>
                    <span className={verification.signatureValid ? 'text-[#1F513B] font-semibold' : 'text-[#C83E2B] font-semibold'}>
                      {verification.signatureValid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#5C5852]">{verification.signatureDetail}</p>
                </div>
                <div className="p-4 space-y-1">
                  <div className="flex justify-between font-mono text-[11.5px]">
                    <span>04 Attestation Mode</span>
                    <span className="font-mono text-[10.5px] font-semibold">{verification.attestationMode}</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-4 text-[12.5px] text-[#5C5852]">
                Lookup a serial number from Cloud Firestore or paste JSON to execute all checks in WebCrypto.
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Inspector */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSimulateTampering}
                disabled={!jsonText}
                className="px-3.5 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] cursor-pointer disabled:opacity-45"
              >
                Simulate Tampering (+5 Score)
              </button>
              <button
                type="button"
                onClick={handleRestoreOriginal}
                disabled={!originalJsonText || (!isTampered && jsonText === originalJsonText)}
                className="px-3.5 py-2 text-[12px] font-medium border border-[#181817] rounded-[2px] cursor-pointer disabled:opacity-45"
              >
                Restore Original
              </button>
            </div>
            <button
              type="button"
              onClick={() => void runVerificationOnJson(jsonText)}
              disabled={!jsonText}
              className="px-3.5 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#FBFAF6] rounded-[2px] cursor-pointer disabled:opacity-45"
            >
              Re-Verify JSON
            </button>
          </div>

          <div className="border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#D6D1C7] bg-[#F2EFE8] flex justify-between font-mono text-[11px] text-[#5C5852]">
              <span>Receipt JSON Inspector</span>
              <span>{isTampered ? 'Modified (+5 score injected)' : 'Zero-Leak Payload'}</span>
            </div>
            <textarea
              rows={24}
              spellCheck={false}
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value);
                setIsTampered(e.target.value !== originalJsonText);
              }}
              className="w-full p-4 font-mono text-[11.5px] leading-[1.6] bg-[#FAF8F3] text-[#181817] focus:outline-none resize-y"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
