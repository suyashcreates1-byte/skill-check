import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { VerifiedTranscriptCard } from '../components/VerifiedTranscriptCard';
import { DEMO_RECEIPT_ID } from '../data/seedData';
import { fetchReceiptById } from '../services/firestoreService';
import type { SkillReceipt } from '../types/skillcheck';

export function VerifyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialId = searchParams.get('id') || DEMO_RECEIPT_ID;

  const [queryId, setQueryId] = useState(initialId);
  const [jsonInput, setJsonInput] = useState('');
  const [receipt, setReceipt] = useState<SkillReceipt | null>(null);
  const [source, setSource] = useState<'firestore' | 'preview' | 'pasted' | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runLookup = useCallback(async (id: string) => {
    const trimmed = id.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchReceiptById(trimmed);
      if (res.receipt) {
        setReceipt(res.receipt);
        setSource(res.source === 'firestore' ? 'firestore' : 'preview');
      } else {
        setReceipt(null);
        setSource(null);
        setError(`No receipt found for ID "${trimmed}". Try ${DEMO_RECEIPT_ID}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to query Firestore receipts.');
      setReceipt(null);
      setSource(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runLookup(initialId);
  }, [initialId, runLookup]);

  const handleLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = queryId.trim();
    if (!cleaned) return;
    setSearchParams({ id: cleaned });
    void runLookup(cleaned);
  };

  const handleParseJson = () => {
    setError(null);
    try {
      const parsed = JSON.parse(jsonInput) as Partial<SkillReceipt>;
      if (!parsed.serialNumber || !parsed.codeHashSha256) {
        throw new Error('JSON must include at least serialNumber and codeHashSha256.');
      }
      setReceipt({
        serialNumber: parsed.serialNumber,
        uid: parsed.uid || 'external-json',
        studentName: parsed.studentName || 'Unnamed Candidate',
        challengeTitle: parsed.challengeTitle || 'Untitled Challenge',
        domain: parsed.domain || 'Unspecified',
        score: typeof parsed.score === 'number' ? parsed.score : 0,
        scoreBreakdown: parsed.scoreBreakdown || {
          correctness: 0,
          processIntegrity: 0,
          reasoning: 0,
        },
        attestationMode: parsed.attestationMode || 'LOCAL_CRYPTO_SANDBOX',
        enclaveProvider: parsed.enclaveProvider || 'Unverified External Payload',
        codeHashSha256: parsed.codeHashSha256,
        telemetryHashSha256: parsed.telemetryHashSha256 || '0'.repeat(64),
        attestationQuote: parsed.attestationQuote || '',
        signatureHex: parsed.signatureHex || '',
        publicKeyPem: parsed.publicKeyPem || '',
        issuedAt: parsed.issuedAt || new Date().toISOString(),
      });
      setSource('pasted');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid receipt JSON.');
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12">
      <div className="pb-6 border-b border-[#D6D1C7]">
        <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
          Public Credential Lookup · Scaffold
        </p>
        <h1 className="font-display text-4xl text-[#181817] mt-1.5">
          Verify a Skill Receipt
        </h1>
        <p className="text-[14px] text-[#5C5852] mt-2 max-w-[65ch]">
          Query public receipts directly from Cloud Firestore without signing in. WebCrypto signature checks and tamper simulation plug in during the next phase.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 pt-8">
        {/* Left Controls */}
        <div className="lg:col-span-5 space-y-8">
          <form onSubmit={handleLookupSubmit} className="space-y-3">
            <label
              htmlFor="receipt-id-input"
              className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]"
            >
              Receipt Serial Number
            </label>
            <div className="flex gap-2.5">
              <input
                id="receipt-id-input"
                type="text"
                value={queryId}
                onChange={(e) => setQueryId(e.target.value)}
                placeholder={DEMO_RECEIPT_ID}
                className="flex-1 px-3.5 py-2.5 font-mono text-[13px] bg-[#FBFAF6] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2.5 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2E2D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Looking up…' : 'Lookup'}
              </button>
            </div>
            <p className="font-mono text-[11px] text-[#5C5852]">
              Seeded demo receipt:{' '}
              <button
                type="button"
                onClick={() => {
                  setQueryId(DEMO_RECEIPT_ID);
                  setSearchParams({ id: DEMO_RECEIPT_ID });
                  void runLookup(DEMO_RECEIPT_ID);
                }}
                className="underline text-[#1F513B] cursor-pointer"
              >
                {DEMO_RECEIPT_ID}
              </button>
            </p>
          </form>

          <div className="pt-6 border-t border-[#D6D1C7] space-y-3">
            <label
              htmlFor="receipt-json-input"
              className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]"
            >
              Or Paste Raw Receipt JSON
            </label>
            <textarea
              id="receipt-json-input"
              rows={7}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='{"serialNumber":"SC-2026-8419","codeHashSha256":"..."}'
              className="w-full p-3.5 font-mono text-[12px] bg-[#FBFAF6] border border-[#D6D1C7] rounded-[2px] text-[#181817] resize-y"
            />
            <button
              type="button"
              onClick={handleParseJson}
              className="px-4 py-2 text-[12px] font-medium border border-[#181817] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] transition-colors cursor-pointer"
            >
              Inspect Pasted JSON
            </button>
          </div>

          {error && (
            <div className="p-3.5 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] text-[12.5px] text-[#7E2317]">
              {error}
            </div>
          )}
        </div>

        {/* Right Output */}
        <div className="lg:col-span-7 space-y-6">
          {receipt ? (
            <>
              <VerifiedTranscriptCard
                receipt={receipt}
                source={source === 'firestore' ? 'firestore' : 'preview'}
                showVerifyLink={false}
              />

              <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px]">
                <div className="px-4 py-2.5 border-b border-[#D6D1C7] flex items-center justify-between font-mono text-[11px] text-[#5C5852]">
                  <span>Raw Receipt Record</span>
                  <span>
                    {source === 'firestore'
                      ? 'Fetched from Firestore'
                      : source === 'preview'
                        ? 'Seed Preview Fallback'
                        : 'Parsed from Pasted JSON'}
                  </span>
                </div>
                <pre className="p-4 overflow-x-auto font-mono text-[11.5px] leading-[1.6] text-[#181817]">
                  {JSON.stringify(receipt, null, 2)}
                </pre>
              </div>
            </>
          ) : (
            <div className="border border-[#D6D1C7] bg-[#ECE8DF]/60 rounded-[3px] p-10 text-center">
              <p className="font-display text-2xl text-[#181817]">Awaiting Receipt Lookup</p>
              <p className="text-[13px] text-[#5C5852] mt-2">
                Enter a serial number such as {DEMO_RECEIPT_ID} or paste a raw receipt payload.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
