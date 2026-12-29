import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  verifyReceiptWithWebCrypto,
  type ReceiptVerificationSteps,
} from '../../shared/receiptCrypto';
import { useSession } from '../context/SessionContext';
import { DEMO_RECEIPT_ID } from '../data/seedData';
import { fetchDemoReceiptFromServer, fetchReceiptById } from '../services/firestoreService';
import type { SkillReceipt } from '../types/skillcheck';

type InputTab = 'lookup' | 'paste';

export function VerifyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { localReceipts, findLocalReceipt } = useSession();

  const initialId = searchParams.get('id') || DEMO_RECEIPT_ID;

  const [tab, setTab] = useState<InputTab>('lookup');
  const [queryId, setQueryId] = useState(initialId);
  const [jsonText, setJsonText] = useState('');
  const [originalJsonText, setOriginalJsonText] = useState('');
  const [activeReceipt, setActiveReceipt] = useState<SkillReceipt | null>(null);
  const [verification, setVerification] = useState<ReceiptVerificationSteps | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [isTampered, setIsTampered] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quickReceiptIds = useMemo(() => {
    const ids = new Set<string>([DEMO_RECEIPT_ID]);
    for (const r of localReceipts) {
      ids.add(r.serialNumber);
    }
    return Array.from(ids);
  }, [localReceipts]);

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
        let found: SkillReceipt | null = null;
        let label = '';

        // 1. Check session-minted receipts
        const localHit = findLocalReceipt(cleanId);
        if (localHit) {
          found = localHit;
          label = 'Session Receipt Store';
        }

        // 2. Demo receipt signed live by server ECDSA P-256 keypair
        if (!found && cleanId === DEMO_RECEIPT_ID) {
          const signedDemo = await fetchDemoReceiptFromServer();
          if (signedDemo) {
            found = signedDemo;
            label = 'Signed Server Specimen';
          }
        }

        // 3. Public Firestore lookup
        if (!found) {
          const fsRes = await fetchReceiptById(cleanId);
          if (fsRes.receipt) {
            found = fsRes.receipt;
            label = fsRes.source === 'firestore' ? 'Cloud Firestore Ledger' : 'Seed Preview';
          }
        }

        if (!found) {
          setActiveReceipt(null);
          setVerification(null);
          setJsonText('');
          setOriginalJsonText('');
          setSourceLabel('');
          setError(`No receipt found for "${cleanId}". Try ${DEMO_RECEIPT_ID}.`);
          return;
        }

        const formatted = JSON.stringify(found, null, 2);
        setJsonText(formatted);
        setOriginalJsonText(formatted);
        setSourceLabel(label);
        await runVerificationOnJson(formatted);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load receipt.');
      } finally {
        setLoading(false);
      }
    },
    [findLocalReceipt, runVerificationOnJson]
  );

  useEffect(() => {
    void loadById(initialId);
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
    setSourceLabel('Pasted JSON Payload');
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
      {/* Page Header */}
      <div className="pb-6 border-b border-[#D6D1C7]">
        <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
          Standalone Zero-Trust Verifier · WebCrypto ECDSA P-256
        </p>
        <h1 className="font-display text-4xl text-[#181817] mt-1.5">
          Verify a Skill Receipt
        </h1>
        <p className="text-[14.5px] text-[#5C5852] mt-2 max-w-[68ch]">
          Verification runs entirely inside your browser using native WebCrypto (SHA-256 + ECDSA P-256) against the canonical zero-leak payload. No login required and zero student source code exposed.
        </p>
      </div>

      {/* Prominent Verdict Stamp Banner */}
      {verification && (
        <div
          role="status"
          aria-live="polite"
          className={`border-2 rounded-[3px] px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            verdictValid
              ? 'border-[#1F513B] bg-[#EFF4F1]'
              : 'border-[#C83E2B] bg-[#FBECE9]'
          }`}
        >
          <div className="space-y-1">
            <p
              className={`font-mono text-[12px] sm:text-[13px] font-semibold tracking-[0.14em] uppercase ${
                verdictValid ? 'text-[#1F513B]' : 'text-[#C83E2B]'
              }`}
            >
              {verdictValid
                ? 'CRYPTOGRAPHICALLY VALID'
                : 'TAMPERED — SIGNATURE MISMATCH'}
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
              className="px-4 py-2 text-[12px] font-medium border border-[#181817] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] transition-colors whitespace-nowrap shrink-0"
            >
              Open Transcript →
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Left Column: Input Tabs + 4-Step Verification Ledger */}
        <div className="lg:col-span-5 space-y-8">
          {/* Editorial Tab Switch */}
          <div className="border-b border-[#D6D1C7] flex gap-6 text-[13px] font-medium">
            <button
              type="button"
              onClick={() => setTab('lookup')}
              className={`pb-2.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'lookup'
                  ? 'text-[#181817] border-[#C83E2B]'
                  : 'text-[#5C5852] border-transparent hover:text-[#181817]'
              }`}
            >
              Lookup by Serial Number
            </button>
            <button
              type="button"
              onClick={() => setTab('paste')}
              className={`pb-2.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'paste'
                  ? 'text-[#181817] border-[#C83E2B]'
                  : 'text-[#5C5852] border-transparent hover:text-[#181817]'
              }`}
            >
              Paste Raw Receipt JSON
            </button>
          </div>

          {tab === 'lookup' ? (
            <div className="space-y-4">
              <form onSubmit={handleLookupSubmit} className="space-y-2.5">
                <label
                  htmlFor="receipt-id-input"
                  className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]"
                >
                  Serial Number
                </label>
                <div className="flex gap-2.5">
                  <input
                    id="receipt-id-input"
                    type="text"
                    value={queryId}
                    onChange={(e) => setQueryId(e.target.value)}
                    placeholder={DEMO_RECEIPT_ID}
                    className="flex-1 px-3.5 py-2.5 font-mono text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2.5 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2F2E2C] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {loading ? 'Verifying…' : 'Verify'}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#5C5852]">
                  Quick-Test Serials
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
                      className={`px-2.5 py-1 font-mono text-[11px] border rounded-[2px] transition-colors cursor-pointer ${
                        queryId === qid
                          ? 'border-[#181817] bg-[#ECE8DF] text-[#181817]'
                          : 'border-[#D6D1C7] bg-[#FBFAF6] text-[#5C5852] hover:border-[#181817] hover:text-[#181817]'
                      }`}
                    >
                      {qid}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[13px] text-[#5C5852]">
                Edit or paste any receipt JSON in the inspector pane to the right, then run client-side verification.
              </p>
              <button
                type="button"
                onClick={handleVerifyPasted}
                className="px-4 py-2 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2F2E2C] transition-colors cursor-pointer"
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

          {/* 4-Step Editorial Verification Ledger */}
          <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] divide-y divide-[#D6D1C7]">
            <div className="px-4 py-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#5C5852]">
              Verification Ledger
            </div>

            {verification ? (
              <>
                <div className="p-4 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[11.5px] font-medium text-[#181817]">
                      01 Receipt Structure &amp; SHA-256 Commitments
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        verification.structureValid ? 'text-[#1F513B]' : 'text-[#C83E2B]'
                      }`}
                    >
                      {verification.structureValid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#5C5852]">{verification.structureDetail}</p>
                </div>

                <div className="p-4 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[11.5px] font-medium text-[#181817]">
                      02 Canonical Payload Reconstruction
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        verification.canonicalReconstructed ? 'text-[#1F513B]' : 'text-[#C83E2B]'
                      }`}
                    >
                      {verification.canonicalReconstructed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#5C5852]">
                    {verification.canonicalReconstructed
                      ? 'Ordered JSON string rebuilt cleanly with zero student source code included.'
                      : 'Could not reconstruct canonical byte sequence.'}
                  </p>
                </div>

                <div className="p-4 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[11.5px] font-medium text-[#181817]">
                      03 ECDSA P-256 Cryptographic Signature
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        verification.signatureValid ? 'text-[#1F513B]' : 'text-[#C83E2B]'
                      }`}
                    >
                      {verification.signatureValid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#5C5852]">{verification.signatureDetail}</p>
                </div>

                <div className="p-4 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[11.5px] font-medium text-[#181817]">
                      04 Attestation Mode Transparency
                    </span>
                    <span className="font-mono text-[10.5px] font-semibold text-[#181817] shrink-0">
                      {verification.attestationMode}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#5C5852]">
                    {verification.attestationMode === 'INTEL_TDX_ENCLAVE'
                      ? 'Hardware-backed Confidential AI TEE attestation quote recorded.'
                      : 'Honest sandbox mode: signed with real server ECDSA P-256 keypair (live TDX activates via TEE_API_KEY).'}
                  </p>
                </div>
              </>
            ) : (
              <div className="p-4 text-[12.5px] text-[#5C5852]">
                Select or paste a receipt to execute all four checks in WebCrypto.
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Tamper Controls + Editable Raw Receipt JSON */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSimulateTampering}
                disabled={!jsonText}
                className="px-3.5 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors cursor-pointer disabled:opacity-45"
              >
                Simulate Tampering (+5 Score)
              </button>
              <button
                type="button"
                onClick={handleRestoreOriginal}
                disabled={!originalJsonText || (!isTampered && jsonText === originalJsonText)}
                className="px-3.5 py-2 text-[12px] font-medium border border-[#181817] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] transition-colors cursor-pointer disabled:opacity-45"
              >
                Restore Original Receipt
              </button>
            </div>
            <button
              type="button"
              onClick={() => void runVerificationOnJson(jsonText)}
              disabled={!jsonText}
              className="px-3.5 py-2 text-[12px] font-medium border border-[#D6D1C7] bg-[#FBFAF6] text-[#181817] rounded-[2px] hover:border-[#181817] transition-colors cursor-pointer disabled:opacity-45"
            >
              Re-Verify JSON
            </button>
          </div>

          <div className="border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#D6D1C7] bg-[#F2EFE8] flex items-center justify-between gap-3 font-mono text-[11px] text-[#5C5852]">
              <span>Receipt JSON Inspector</span>
              <span>
                {isTampered
                  ? 'Modified (+5 score injected)'
                  : sourceLabel || 'Awaiting input'}
              </span>
            </div>
            <textarea
              aria-label="Receipt JSON payload"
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
