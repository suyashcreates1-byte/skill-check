import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '../components/CodeEditor';
import { useSession } from '../context/SessionContext';
import { REFERENCE_FIXES, runChallengeTests, sha256Hex } from '../data/challengeRunner';
import { useProcessTelemetry } from '../hooks/useProcessTelemetry';
import { createSubmission } from '../services/firestoreService';
import type {
  ChallengeTestSummary,
  LocalSubmissionRecord,
  TeeEvaluateResponse,
} from '../types/skillcheck';

type SealStage = 'idle' | 'hashing' | 'evaluating' | 'recording' | 'done' | 'error';

function formatClock(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function countSentences(text: string) {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6).length;
}

export function WorkspacePage() {
  const {
    challenges,
    challengesSource,
    catalogLoading,
    user,
    judgeProfile,
    demoReceipt,
    receiptChallengeTitles,
    localSubmissions,
    addLocalSubmission,
  } = useSession();

  const [selectedId, setSelectedId] = useState<string>('');
  const [code, setCode] = useState<string>('');
  const [explanation, setExplanation] = useState<string>('');
  const [testSummary, setTestSummary] = useState<ChallengeTestSummary | null>(null);
  const [runningTests, setRunningTests] = useState(false);

  const [sealStage, setSealStage] = useState<SealStage>('idle');
  const [sealError, setSealError] = useState<string | null>(null);
  const [lastSubmission, setLastSubmission] = useState<LocalSubmissionRecord | null>(null);
  const [payloadDrawerOpen, setPayloadDrawerOpen] = useState(false);

  const initializedChallengeRef = useRef<string | null>(null);

  const telemetry = useProcessTelemetry();

  const { reset: resetTelemetry } = telemetry;

  const selectedChallenge = useMemo(
    () => challenges.find((c) => c.id === selectedId) || challenges[0] || null,
    [challenges, selectedId]
  );

  // Initialize or reset workbench cleanly whenever active challenge changes
  useEffect(() => {
    if (!selectedChallenge) return;
    if (initializedChallengeRef.current === selectedChallenge.id) return;

    initializedChallengeRef.current = selectedChallenge.id;
    setCode(selectedChallenge.starterCode);
    setExplanation('');
    setTestSummary(null);
    setSealStage('idle');
    setSealError(null);
    setLastSubmission(null);
    setPayloadDrawerOpen(false);
    resetTelemetry(selectedChallenge.testCases.length || 3);
  }, [selectedChallenge, resetTelemetry]);

  const completedTitlesSet = useMemo(() => {
    const titles = new Set<string>(receiptChallengeTitles);
    if (judgeProfile) {
      titles.add(demoReceipt.challengeTitle);
    }
    for (const sub of localSubmissions) {
      titles.add(sub.challengeTitle);
    }
    return titles;
  }, [receiptChallengeTitles, judgeProfile, demoReceipt.challengeTitle, localSubmissions]);

  const handleSelectChallenge = (id: string) => {
    if (selectedChallenge?.id === id) return;
    initializedChallengeRef.current = null;
    setSelectedId(id);
  };

  const handleCodeChange = (nextCode: string) => {
    setCode(nextCode);
    telemetry.recordEdit();
  };

  const handleResetStarter = () => {
    if (!selectedChallenge) return;
    setCode(selectedChallenge.starterCode);
    setTestSummary(null);
    setSealStage('idle');
    setSealError(null);
    telemetry.reset(selectedChallenge.testCases.length || 3);
  };

  const handleRunTests = async () => {
    if (!selectedChallenge) return;
    setRunningTests(true);
    setSealError(null);
    try {
      const summary = await runChallengeTests(selectedChallenge.id, code);
      setTestSummary(summary);
      telemetry.recordTestRun(summary.passed, summary.total);
    } finally {
      setRunningTests(false);
    }
  };

  const handlePrefillJudgeFix = async () => {
    if (!selectedChallenge) return;
    const refFix = REFERENCE_FIXES[selectedChallenge.id];
    if (!refFix) return;
    setCode(refFix.code);
    setExplanation(refFix.explanation);
    setSealError(null);
    setSealStage('idle');
    telemetry.loadJudgeDemoProgression(selectedChallenge.testCases.length || 3);

    setRunningTests(true);
    try {
      const summary = await runChallengeTests(selectedChallenge.id, refFix.code);
      setTestSummary(summary);
    } finally {
      setRunningTests(false);
    }
  };

  const explanationTrimmed = explanation.trim();
  const sentenceCount = countSentences(explanation);
  const canSubmit =
    Boolean(selectedChallenge) &&
    telemetry.testRuns >= 1 &&
    explanationTrimmed.length >= 40 &&
    sealStage !== 'hashing' &&
    sealStage !== 'evaluating' &&
    sealStage !== 'recording';

  const handleSealAndGrade = async () => {
    if (!selectedChallenge || !canSubmit) return;
    setSealError(null);
    setPayloadDrawerOpen(false);

    const passed = testSummary?.passed ?? 0;
    const total = testSummary?.total ?? (selectedChallenge.testCases.length || 3);

    try {
      // 01 Hashing code & telemetry (SHA-256)
      setSealStage('hashing');
      const finalMilestones = telemetry.recordSubmit(passed, total);
      const telemetrySnapshot = telemetry.getTelemetrySnapshot(finalMilestones);

      const [codeHashSha256, telemetryHashSha256] = await Promise.all([
        sha256Hex(code),
        sha256Hex(JSON.stringify(telemetrySnapshot)),
      ]);

      // 02 Sending to /api/tee/evaluate
      setSealStage('evaluating');
      const response = await fetch('/api/tee/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: selectedChallenge.id,
          challengeTitle: selectedChallenge.title,
          domain: selectedChallenge.domain,
          finalCode: code,
          explanationText: explanationTrimmed,
          testSummary: { passed, total },
          telemetry: telemetrySnapshot,
        }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || `Evaluation endpoint returned HTTP ${response.status}`);
      }

      const backendData = (await response.json()) as TeeEvaluateResponse;
      const computedScore =
        typeof backendData.estimatedScore === 'number'
          ? backendData.estimatedScore
          : Math.round((passed / Math.max(1, total)) * 100);

      // 03 Recording submission (Firestore if signed in, local session otherwise)
      setSealStage('recording');
      let persistedTo: 'firestore' | 'local_preview' = 'local_preview';
      let recordId = `local-${Date.now()}`;

      if (user) {
        recordId = await createSubmission({
          uid: user.uid,
          challengeId: selectedChallenge.id,
          challengeTitle: selectedChallenge.title,
          finalCode: code,
          explanationText: explanationTrimmed,
          telemetry: telemetrySnapshot,
          score: computedScore,
          status: 'evaluated',
        });
        persistedTo = 'firestore';
      }

      const record: LocalSubmissionRecord = {
        id: recordId,
        challengeId: selectedChallenge.id,
        challengeTitle: selectedChallenge.title,
        domain: selectedChallenge.domain,
        finalCode: code,
        explanationText: explanationTrimmed,
        testSummary: { passed, total },
        telemetry: telemetrySnapshot,
        codeHashSha256,
        telemetryHashSha256,
        pastedChars: telemetry.pastedChars,
        score: computedScore,
        status: 'evaluated',
        persistedTo,
        backendResponse: backendData,
        submittedAt: new Date().toISOString(),
      };

      addLocalSubmission(record);
      setLastSubmission(record);
      setSealStage('done');
    } catch (err) {
      setSealStage('error');
      setSealError(
        err instanceof Error ? err.message : 'Unable to seal and evaluate submission.'
      );
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12">
      {/* Page Title Bar */}
      <div className="pb-6 border-b border-[#D6D1C7] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
            Proof-of-Process Studio · Live Sandbox
          </p>
          <h1 className="font-display text-4xl text-[#181817] mt-1.5">
            Hands-On Verification Labs
          </h1>
        </div>
        <p className="font-mono text-[11px] text-[#5C5852]">
          {challengesSource === 'firestore' ? 'Firestore Catalog' : 'Seed Preview'} ·{' '}
          {user ? 'Signed-in Persistence' : judgeProfile ? 'Judge Preview Mode' : 'Guest Session'}
        </p>
      </div>

      {/* 2-Column Asymmetric Split (3 / 9) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#D6D1C7]">
        {/* Left Rail (3 cols) */}
        <aside className="lg:col-span-3 lg:border-r border-[#D6D1C7] divide-y divide-[#D6D1C7]">
          {catalogLoading && challenges.length === 0 ? (
            <div className="py-8 pr-5 text-sm text-[#5C5852]">Loading challenges…</div>
          ) : (
            challenges.map((challenge, idx) => {
              const active = selectedChallenge?.id === challenge.id;
              const isCompleted = completedTitlesSet.has(challenge.title);
              return (
                <button
                  key={challenge.id}
                  type="button"
                  onClick={() => handleSelectChallenge(challenge.id)}
                  className={`w-full text-left py-6 px-4 -mx-0 transition-colors cursor-pointer ${
                    active ? 'bg-[#ECE8DF]' : 'hover:bg-[#ECE8DF]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#5C5852]">
                    <span className="tabular-nums text-[#C83E2B] font-semibold">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="whitespace-nowrap">
                      {challenge.difficulty} · {challenge.estimatedMinutes}m
                    </span>
                  </div>
                  <h2 className="font-display text-[21px] leading-snug text-[#181817] mt-2">
                    {challenge.title}
                  </h2>
                  <p className="font-mono text-[11px] text-[#5C5852] mt-1.5">
                    {challenge.domain}
                  </p>
                  {isCompleted && (
                    <p className="font-mono text-[10px] font-semibold tracking-[0.08em] uppercase text-[#1F513B] mt-2.5">
                      Receipt Recorded
                    </p>
                  )}
                </button>
              );
            })
          )}
        </aside>

        {/* Main Workbench (9 cols) */}
        <section className="lg:col-span-9 py-8 lg:pl-10 space-y-6">
          {!selectedChallenge ? (
            <p className="text-sm text-[#5C5852]">
              Select a debugging challenge from the left rail to begin.
            </p>
          ) : (
            <>
              {/* A. Challenge Brief Header */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-mono text-[11px] tracking-[0.08em] uppercase text-[#5C5852]">
                    {selectedChallenge.domain} · {selectedChallenge.difficulty} ·{' '}
                    {selectedChallenge.estimatedMinutes} min
                  </p>
                  {completedTitlesSet.has(selectedChallenge.title) && (
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1F513B]">
                      Prior Record Found
                    </span>
                  )}
                </div>
                <h2 className="font-display text-3xl sm:text-[34px] leading-tight text-[#181817] mt-1.5">
                  {selectedChallenge.title}
                </h2>
                <p className="text-[14.5px] leading-[1.68] text-[#5C5852] mt-2.5 max-w-[68ch]">
                  {selectedChallenge.brokenDescription}
                </p>
              </div>

              {/* Single-Line Transparent Process Telemetry Strip */}
              <div
                aria-label="Recorded process telemetry"
                className="py-2.5 border-y border-[#D6D1C7] font-mono text-[11px] sm:text-[11.5px] tracking-[0.05em] text-[#181817] flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums"
              >
                <span>ELAPSED: {formatClock(telemetry.elapsedSeconds)}</span>
                <span aria-hidden="true" className="text-[#5C5852]">·</span>
                <span>EDITS: {telemetry.editCount}</span>
                <span aria-hidden="true" className="text-[#5C5852]">·</span>
                <span>TEST RUNS: {telemetry.testRuns}</span>
                <span aria-hidden="true" className="text-[#5C5852]">·</span>
                <span>
                  PASTES: {telemetry.pasteEvents}
                  {telemetry.pastedChars > 0 ? ` (${telemetry.pastedChars} chars)` : ''}
                </span>
                <span aria-hidden="true" className="text-[#5C5852]">·</span>
                <span>SNAPSHOTS: {telemetry.milestones.length}</span>
              </div>

              {/* B. Editor Controls + Light-Paper Monospace Code Editor */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetStarter}
                      className="px-3 py-1.5 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] transition-colors cursor-pointer"
                    >
                      Reset Starter Code
                    </button>

                    {judgeProfile && (
                      <button
                        type="button"
                        onClick={() => void handlePrefillJudgeFix()}
                        disabled={runningTests}
                        className="px-3 py-1.5 text-[12px] font-medium border border-[#C83E2B]/60 bg-[#FBECE9] text-[#7E2317] rounded-[2px] hover:border-[#C83E2B] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        Prefill Reference Fix (Judge Demo)
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleRunTests()}
                    disabled={runningTests}
                    className="px-4 py-1.5 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2F2E2C] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {runningTests ? 'Running Tests…' : 'Run Local Unit Tests'}
                  </button>
                </div>

                <CodeEditor
                  value={code}
                  onChange={handleCodeChange}
                  onPasteChars={(count) => telemetry.recordPaste(count)}
                  ariaLabel={`Code editor for ${selectedChallenge.title}`}
                />
                <p className="font-mono text-[10.5px] text-[#5C5852]">
                  Tab inserts 2 spaces · Shift+Tab outdents · Tests run inside an isolated browser worker (2.5s timeout).
                </p>
              </div>

              {/* Editorial Test Ledger */}
              <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px]">
                <div className="px-4 py-2.5 border-b border-[#D6D1C7] flex items-center justify-between gap-3">
                  <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]">
                    Unit Test Ledger
                  </h3>
                  {testSummary ? (
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        testSummary.passed === testSummary.total && !testSummary.runtimeError
                          ? 'text-[#1F513B]'
                          : 'text-[#C83E2B]'
                      }`}
                    >
                      {testSummary.passed}/{testSummary.total} Passing
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] text-[#5C5852]">
                      Not yet executed
                    </span>
                  )}
                </div>

                {testSummary?.runtimeError && (
                  <div className="p-4 border-b border-[#D6D1C7] bg-[#FBECE9] text-[12.5px] text-[#7E2317] font-mono break-words">
                    Runtime error: {testSummary.runtimeError}
                  </div>
                )}

                {!testSummary ? (
                  <ul className="divide-y divide-[#D6D1C7]">
                    {selectedChallenge.testCases.map((tc) => (
                      <li key={tc.name} className="px-4 py-3.5 flex items-baseline justify-between gap-4">
                        <div>
                          <p className="text-[13px] font-medium text-[#181817]">{tc.name}</p>
                          <p className="text-[12px] text-[#5C5852] mt-0.5">{tc.description}</p>
                        </div>
                        <span className="font-mono text-[11px] text-[#5C5852] shrink-0">PENDING</span>
                      </li>
                    ))}
                  </ul>
                ) : testSummary.results.length > 0 ? (
                  <ul className="divide-y divide-[#D6D1C7]">
                    {testSummary.results.map((result) => (
                      <li key={result.name} className="px-4 py-3.5 space-y-1.5">
                        <div className="flex items-baseline justify-between gap-4">
                          <p className="text-[13px] font-medium text-[#181817]">{result.name}</p>
                          <span
                            className={`font-mono text-[11px] font-semibold tracking-[0.08em] shrink-0 ${
                              result.passed ? 'text-[#1F513B]' : 'text-[#C83E2B]'
                            }`}
                          >
                            {result.passed ? 'PASS' : 'FAIL'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-[#5C5852]">
                          <p className="break-words">
                            <span className="text-[#181817]">Expected:</span> {result.expected}
                          </p>
                          <p className="break-words">
                            <span className="text-[#181817]">Actual:</span> {result.actual}
                          </p>
                        </div>
                        {result.error && (
                          <p className="font-mono text-[11px] text-[#C83E2B] break-words">
                            Error: {result.error}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-4 text-[12.5px] text-[#5C5852]">
                    Fix the runtime or syntax issue above and re-run local unit tests.
                  </p>
                )}
              </div>

              {/* D. Mandatory Human Reasoning Box */}
              <div className="space-y-2.5 pt-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label
                    htmlFor="explain-fix-textarea"
                    className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#181817]"
                  >
                    Explain Your Fix (2+ Sentences Required)
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      explanationTrimmed.length >= 40 ? 'text-[#1F513B]' : 'text-[#5C5852]'
                    }`}
                  >
                    {explanationTrimmed.length}/40+ chars · {sentenceCount} sentence{sentenceCount === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-[13px] text-[#5C5852] leading-relaxed">
                  Briefly explain what caused the bug and why your change fixes it. This explanation is hashed and evaluated alongside your code inside the TEE.
                </p>
                <textarea
                  id="explain-fix-textarea"
                  rows={4}
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Describe the root cause you found and how your patch prevents it..."
                  className="w-full p-3.5 text-[13.5px] leading-[1.6] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[3px] text-[#181817] resize-y focus:bg-[#FDFCF9]"
                />
              </div>

              {/* Submission Action Row */}
              <div className="pt-4 border-t border-[#D6D1C7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="font-mono text-[11px] text-[#5C5852]">
                  {telemetry.testRuns < 1
                    ? 'Run local unit tests at least once to unlock submission.'
                    : explanationTrimmed.length < 40
                      ? 'Add at least 40 characters explaining your fix to unlock submission.'
                      : 'Ready to hash code, telemetry trace, and explanation.'}
                </p>

                <button
                  type="button"
                  onClick={() => void handleSealAndGrade()}
                  disabled={!canSubmit}
                  className="px-6 py-3 text-[13px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {sealStage === 'hashing' || sealStage === 'evaluating' || sealStage === 'recording'
                    ? 'Sealing Submission…'
                    : 'Seal & Grade in TEE Enclave'}
                </button>
              </div>

              {/* Editorial Progress Ledger */}
              {sealStage !== 'idle' && (
                <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-5 space-y-3">
                  <ol className="space-y-2 font-mono text-[11.5px]">
                    <li
                      className={
                        sealStage === 'hashing'
                          ? 'text-[#C83E2B] font-semibold'
                          : 'text-[#1F513B]'
                      }
                    >
                      01 Hashing code &amp; telemetry (SHA-256)
                      {sealStage === 'hashing' ? ' · in progress' : ' · complete'}
                    </li>
                    <li
                      className={
                        sealStage === 'hashing'
                          ? 'text-[#5C5852]'
                          : sealStage === 'evaluating'
                            ? 'text-[#C83E2B] font-semibold'
                            : sealStage === 'error'
                              ? 'text-[#C83E2B]'
                              : 'text-[#1F513B]'
                      }
                    >
                      02 Sending to /api/tee/evaluate
                      {sealStage === 'evaluating'
                        ? ' · in progress'
                        : sealStage === 'hashing'
                          ? ' · pending'
                          : sealStage === 'error'
                            ? ' · interrupted'
                            : ' · complete'}
                    </li>
                    <li
                      className={
                        sealStage === 'recording'
                          ? 'text-[#C83E2B] font-semibold'
                          : sealStage === 'done'
                            ? 'text-[#1F513B]'
                            : 'text-[#5C5852]'
                      }
                    >
                      03 Recording submission
                      {sealStage === 'recording'
                        ? ' · in progress'
                        : sealStage === 'done'
                          ? user
                            ? ' · saved to Cloud Firestore'
                            : ' · saved to local Judge Preview'
                          : ' · pending'}
                    </li>
                  </ol>

                  {sealError && (
                    <p className="text-[12.5px] font-mono text-[#C83E2B] pt-2 border-t border-[#D6D1C7]">
                      {sealError}
                    </p>
                  )}

                  {sealStage === 'done' && lastSubmission && (
                    <div className="pt-3 border-t border-[#D6D1C7] flex flex-wrap items-center justify-between gap-3">
                      <div className="text-[13px] text-[#181817]">
                        <span className="font-mono font-semibold text-[#1F513B] mr-2">
                          SUBMITTED
                        </span>
                        {lastSubmission.testSummary.passed}/{lastSubmission.testSummary.total} tests passing · Preliminary score{' '}
                        <span className="font-mono font-semibold tabular-nums">
                          {lastSubmission.score}/100
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPayloadDrawerOpen((prev) => !prev)}
                        className="px-3.5 py-1.5 text-[12px] font-medium border border-[#181817] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:bg-[#ECE8DF] transition-colors cursor-pointer"
                      >
                        {payloadDrawerOpen ? 'Hide Evaluation Payload' : 'View Evaluation Payload'}
                      </button>
                    </div>
                  )}

                  {payloadDrawerOpen && lastSubmission && (
                    <div className="mt-3 pt-3 border-t border-[#D6D1C7]">
                      <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#5C5852] mb-2">
                        Temporary Evaluation Payload (Step 3 replaces this with the signed Cryptographic Skill Transcript)
                      </p>
                      <pre className="p-3.5 bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] font-mono text-[11px] leading-[1.55] text-[#181817] overflow-x-auto max-h-[320px]">
                        {JSON.stringify(
                          {
                            id: lastSubmission.id,
                            persistedTo: lastSubmission.persistedTo,
                            challengeId: lastSubmission.challengeId,
                            testSummary: lastSubmission.testSummary,
                            codeHashSha256: lastSubmission.codeHashSha256,
                            telemetryHashSha256: lastSubmission.telemetryHashSha256,
                            pastedChars: lastSubmission.pastedChars,
                            telemetry: lastSubmission.telemetry,
                            backendResponse: lastSubmission.backendResponse,
                          },
                          null,
                          2
                        )}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
