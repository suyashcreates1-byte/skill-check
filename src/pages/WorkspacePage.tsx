import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CodeEditor } from '../components/CodeEditor';
import { VideoEvidenceRecorder } from '../components/VideoEvidenceRecorder';
import { useSession } from '../context/SessionContext';
import { useProcessTelemetry } from '../hooks/useProcessTelemetry';
import { createReceipt, createSubmission } from '../services/firestoreService';
import { saveEvidenceVideoToFirestore, sha256HexText } from '../services/videoEvidenceService';
import {
  SKILL_DOMAINS,
  type AttachedVideoEvidence,
  type ChallengeTestSummary,
  type SkillDomain,
  type TeeEvaluateResponse,
} from '../types/skillcheck';

type SealStage = 'idle' | 'testing' | 'hashing' | 'evaluating' | 'recording' | 'done' | 'error';

function formatClock(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function WorkspacePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedDomain = searchParams.get('domain')?.trim() || '';

  const {
    selectedDomain,
    filteredCurricula,
    catalogLoading,
    catalogError,
    user,
    profile,
    receiptChallengeTitles,
    signInWithGoogle,
    selectDomain,
    addCreatedReceipt,
    refreshUserReceipts,
  } = useSession();

  const [selectedId, setSelectedId] = useState<string>('');
  const [draftText, setDraftText] = useState<string>('');
  const [explanation, setExplanation] = useState<string>('');
  const [videoEvidence, setVideoEvidence] = useState<AttachedVideoEvidence | null>(null);
  const [testSummary, setTestSummary] = useState<ChallengeTestSummary | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [runningTests, setRunningTests] = useState(false);
  const [testConsoleExpanded, setTestConsoleExpanded] = useState(false);
  const [testRunPulse, setTestRunPulse] = useState(false);
  const [lastTestRunAt, setLastTestRunAt] = useState<string | null>(null);
  const [checkedRubric, setCheckedRubric] = useState<string[]>([]);

  // Layer 3 — Curveball Defense state
  const [curveballQuestion, setCurveballQuestion] = useState<string>('');
  const [curveballFocus, setCurveballFocus] = useState<string>('');
  const [curveballLoading, setCurveballLoading] = useState(false);
  const [curveballError, setCurveballError] = useState<string | null>(null);

  const [sealStage, setSealStage] = useState<SealStage>('idle');
  const [sealError, setSealError] = useState<string | null>(null);
  const [showSignInPrompt, setShowSignInPrompt] = useState(false);

  const initializedIdRef = useRef<string | null>(null);
  const appliedUrlDomainRef = useRef<string>('');
  const editorSectionRef = useRef<HTMLDivElement>(null);
  const testConsoleRef = useRef<HTMLDivElement>(null);
  const rubricSectionRef = useRef<HTMLDivElement>(null);
  const explanationSectionRef = useRef<HTMLDivElement>(null);
  const defenseSectionRef = useRef<HTMLDivElement>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const telemetry = useProcessTelemetry();
  const { reset: resetTelemetry } = telemetry;

  // Apply ?domain= once if it matches one of the 4 tracks
  useEffect(() => {
    if (!requestedDomain || appliedUrlDomainRef.current === requestedDomain) return;
    const match = SKILL_DOMAINS.find((d) => d.toLowerCase() === requestedDomain.toLowerCase());
    if (match && match !== selectedDomain) {
      appliedUrlDomainRef.current = requestedDomain;
      void selectDomain(match as SkillDomain);
    }
  }, [requestedDomain, selectedDomain, selectDomain]);

  const activeCurriculum = useMemo(() => {
    if (selectedId) {
      const hit = filteredCurricula.find((c) => c.id === selectedId);
      if (hit) return hit;
    }
    return filteredCurricula[0] || null;
  }, [filteredCurricula, selectedId]);

  // Reset editor cleanly whenever domain or active role changes
  useEffect(() => {
    if (!activeCurriculum) return;
    if (initializedIdRef.current === activeCurriculum.id) return;

    initializedIdRef.current = activeCurriculum.id;
    const initialBody =
      activeCurriculum.checkType === 'code_and_video'
        ? activeCurriculum.starterCode || ''
        : activeCurriculum.caseTemplate || '';
    setDraftText(initialBody);
    setExplanation('');
    setTestSummary(null);
    setTestError(null);
    setTestConsoleExpanded(false);
    setTestRunPulse(false);
    setLastTestRunAt(null);
    setCheckedRubric([]);
    setCurveballQuestion('');
    setCurveballFocus('');
    setCurveballError(null);
    setSealStage('idle');
    setSealError(null);
    setVideoEvidence((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    resetTelemetry(activeCurriculum.testCases?.length || activeCurriculum.rubric.length || 4);
  }, [activeCurriculum, resetTelemetry]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const completedTitlesSet = useMemo(
    () => new Set<string>(receiptChallengeTitles),
    [receiptChallengeTitles]
  );

  const isCodeMode = activeCurriculum?.checkType === 'code_and_video';
  const explanationTrimmed = explanation.trim();
  const explanationReady = explanationTrimmed.length >= 15;
  const draftReady = draftText.trim().length >= (isCodeMode ? 15 : 80);
  const allTestsPassed = Boolean(
    testSummary &&
      testSummary.total > 0 &&
      testSummary.passed === testSummary.total &&
      !testSummary.runtimeError
  );
  const totalRubricItems = activeCurriculum?.rubric.length || 4;
  const rubricStepDone =
    checkedRubric.length >= totalRubricItems || (checkedRubric.length > 0 && explanationReady);

  // 3-step adaptive progress state
  const stepStatuses = useMemo(() => {
    const step1Done = isCodeMode ? allTestsPassed : draftReady;
    const step2Done = isCodeMode ? explanationReady : rubricStepDone;
    const step3Done = Boolean(curveballQuestion && videoEvidence);

    const activeStep = !step1Done ? 1 : !step2Done ? 2 : !step3Done ? 3 : 0;

    return isCodeMode
      ? [
          {
            num: 1,
            label: 'Fix the buggy code & pass 3/3 tests',
            done: step1Done,
            active: activeStep === 1,
            meta: testSummary
              ? `${testSummary.passed}/${testSummary.total} passing`
              : runningTests
                ? 'Running…'
                : 'Not run yet',
            targetRef: testSummary ? testConsoleRef : editorSectionRef,
          },
          {
            num: 2,
            label: 'Write your brief explanation',
            done: step2Done,
            active: activeStep === 2,
            meta: explanationReady ? 'Ready' : `${explanationTrimmed.length}/15+ chars`,
            targetRef: explanationSectionRef,
          },
          {
            num: 3,
            label: 'Answer the curveball & record video defense',
            done: step3Done,
            active: activeStep === 3,
            meta: step3Done
              ? 'Ready to seal'
              : curveballQuestion
                ? 'Record video'
                : videoEvidence
                  ? 'Generate curveball'
                  : 'Pending',
            targetRef: defenseSectionRef,
          },
        ]
      : [
          {
            num: 1,
            label: 'Write your structured plan/audit',
            done: step1Done,
            active: activeStep === 1,
            meta: draftReady ? `${draftText.trim().length} chars` : `${draftText.trim().length}/80+ chars`,
            targetRef: editorSectionRef,
          },
          {
            num: 2,
            label: 'Check against the role rubric',
            done: step2Done,
            active: activeStep === 2,
            meta: `${checkedRubric.length}/${totalRubricItems} checked`,
            targetRef: rubricSectionRef,
          },
          {
            num: 3,
            label: 'Answer the curveball & record video defense',
            done: step3Done,
            active: activeStep === 3,
            meta: step3Done
              ? 'Ready to seal'
              : curveballQuestion
                ? 'Record video'
                : videoEvidence
                  ? 'Generate curveball'
                  : 'Pending',
            targetRef: defenseSectionRef,
          },
        ];
  }, [
    isCodeMode,
    allTestsPassed,
    draftReady,
    explanationReady,
    rubricStepDone,
    curveballQuestion,
    videoEvidence,
    testSummary,
    runningTests,
    explanationTrimmed.length,
    draftText,
    checkedRubric.length,
    totalRubricItems,
  ]);

  const isBusy =
    sealStage === 'testing' ||
    sealStage === 'hashing' ||
    sealStage === 'evaluating' ||
    sealStage === 'recording';

  const handleSelectCurriculum = (id: string) => {
    if (activeCurriculum?.id === id) return;
    initializedIdRef.current = null;
    setSelectedId(id);
  };

  const handleDraftChange = (next: string) => {
    setDraftText(next);
    telemetry.recordEdit();
  };

  const handleResetStarter = () => {
    if (!activeCurriculum) return;
    setDraftText(
      activeCurriculum.checkType === 'code_and_video'
        ? activeCurriculum.starterCode || ''
        : activeCurriculum.caseTemplate || ''
    );
    setTestSummary(null);
    setTestError(null);
    setTestConsoleExpanded(false);
    setLastTestRunAt(null);
    setCheckedRubric([]);
    setCurveballQuestion('');
    setCurveballFocus('');
    setCurveballError(null);
    setSealStage('idle');
    setSealError(null);
    resetTelemetry(activeCurriculum.testCases?.length || activeCurriculum.rubric.length || 4);
  };

  const revealTestConsole = () => {
    setTestConsoleExpanded(true);
    setTestRunPulse(true);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setTestRunPulse(false), 1800);
    requestAnimationFrame(() => {
      testConsoleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const executeServerTests = async (): Promise<ChallengeTestSummary> => {
    if (!activeCurriculum) throw new Error('Select a role check first.');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/api/workspace/run-tests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: activeCurriculum.id,
          code: draftText,
          testCases: activeCurriculum.testCases || [],
        }),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const msg =
          (parsed && typeof parsed.error === 'string' && parsed.error) ||
          `Test runner returned HTTP ${response.status}.`;
        throw new Error(msg);
      }

      if (!parsed) {
        throw new Error('Test runner returned an empty or invalid JSON response.');
      }

      const rawResults = Array.isArray(parsed.results)
        ? (parsed.results as ChallengeTestSummary['results'])
        : [];
      const passedCount =
        typeof parsed.passedCount === 'number'
          ? parsed.passedCount
          : rawResults.filter((r) => Boolean(r?.passed)).length;
      const totalCount =
        typeof parsed.totalCount === 'number' && parsed.totalCount > 0
          ? parsed.totalCount
          : rawResults.length || activeCurriculum.testCases?.length || 1;
      const runtimeError =
        typeof parsed.runtimeError === 'string' && parsed.runtimeError.trim()
          ? parsed.runtimeError.trim()
          : undefined;

      if (rawResults.length === 0 && !runtimeError) {
        throw new Error('No test case results were returned by the sandbox.');
      }

      return {
        passed: passedCount,
        total: totalCount,
        executionMs:
          typeof parsed.executionMs === 'number' ? parsed.executionMs : undefined,
        results: rawResults,
        runtimeError,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Test runner timed out after 12 seconds. Please retry.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  };

  const handleRunTests = async () => {
    if (!activeCurriculum || !isCodeMode || runningTests) return;
    setRunningTests(true);
    setTestError(null);
    setSealError(null);
    setTestConsoleExpanded(true);
    try {
      const summary = await executeServerTests();
      setTestSummary(summary);
      setLastTestRunAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      telemetry.recordTestRun(summary.passed, summary.total);
      revealTestConsole();
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Unable to reach server test runner.');
      revealTestConsole();
    } finally {
      setRunningTests(false);
    }
  };

  const handleGenerateCurveball = async () => {
    if (!activeCurriculum) return;
    setCurveballLoading(true);
    setCurveballError(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch('/api/workspace/curveball', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeTitle: activeCurriculum.title,
          domain: activeCurriculum.domain,
          checkType: activeCurriculum.checkType,
          taskBrief: activeCurriculum.taskBrief,
          submissionText: draftText,
        }),
        signal: controller.signal,
      });

      const body = (await response.json().catch(() => null)) as {
        question?: string;
        focusArea?: string;
        error?: string;
      } | null;

      if (!response.ok || !body?.question) {
        throw new Error(body?.error || `Defense question request failed (HTTP ${response.status}).`);
      }

      setCurveballQuestion(body.question);
      setCurveballFocus(body.focusArea || 'Defense Check');
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setCurveballError('Defense question request timed out after 18s. Click Retry.');
      } else {
        setCurveballError(
          err instanceof Error ? err.message : 'Could not generate defense question.'
        );
      }
    } finally {
      clearTimeout(timer);
      setCurveballLoading(false);
    }
  };

  const handleSealAndSubmit = async () => {
    if (!activeCurriculum || isBusy) return;
    setSealError(null);
    setTestError(null);

    if (!user) {
      setShowSignInPrompt(true);
      return;
    }

    if (!draftReady) {
      setSealError(
        isCodeMode
          ? 'Enter your solution code before submitting.'
          : 'Write a substantive case brief or UX critique (80+ characters) before submitting.'
      );
      return;
    }

    if (!explanationReady) {
      setSealError('Add at least a 1-sentence explanation (15+ characters) before submitting.');
      return;
    }

    try {
      let passed = testSummary?.passed ?? 0;
      let total = Math.max(1, testSummary?.total || activeCurriculum.testCases?.length || 4);
      let autoRanTests = false;

      if (isCodeMode && !testSummary) {
        setSealStage('testing');
        setRunningTests(true);
        try {
          const ran = await executeServerTests();
          setTestSummary(ran);
          passed = ran.passed;
          total = Math.max(1, ran.total || activeCurriculum.testCases?.length || 1);
          telemetry.recordTestRun(passed, total);
          autoRanTests = true;
        } finally {
          setRunningTests(false);
        }
      }

      const studentName = profile?.displayName || user.displayName || 'Verified Student';

      setSealStage('hashing');
      const finalMilestones = telemetry.recordSubmit(passed, total, autoRanTests);
      const telemetrySnapshot = telemetry.getTelemetrySnapshot(
        finalMilestones,
        autoRanTests ? telemetry.testRuns + 1 : telemetry.testRuns
      );
      await Promise.all([
        sha256HexText(draftText),
        sha256HexText(JSON.stringify(telemetrySnapshot)),
      ]);

      const videoEvidenceId = videoEvidence
        ? `vid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
        : '';

      setSealStage('evaluating');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 32000);
      let data: TeeEvaluateResponse;
      try {
        const response = await fetch('/api/tee/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            challengeId: activeCurriculum.id,
            challengeTitle: activeCurriculum.title,
            domain: activeCurriculum.domain,
            checkType: activeCurriculum.checkType,
            taskBrief: activeCurriculum.taskBrief,
            rubric: activeCurriculum.rubric,
            curveballQuestion: curveballQuestion || undefined,
            studentName,
            uid: user.uid,
            finalCode: draftText,
            explanationText: explanationTrimmed,
            testSummary: { passed, total },
            telemetry: telemetrySnapshot,
            ...(videoEvidence
              ? {
                  videoEvidenceId,
                  videoBase64: videoEvidence.base64Data,
                  videoMimeType: videoEvidence.mimeType,
                }
              : {}),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errBody = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(errBody?.error || `Evaluation endpoint returned HTTP ${response.status}`);
        }

        data = (await response.json()) as TeeEvaluateResponse;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          throw new Error('Evaluation timed out after 32s. Please retry submitting.');
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }

      const mintedReceipt = data.receipt;

      setSealStage('recording');
      if (videoEvidence && videoEvidenceId) {
        await saveEvidenceVideoToFirestore({
          videoId: videoEvidenceId,
          uid: user.uid,
          receiptId: mintedReceipt.serialNumber,
          mimeType: videoEvidence.mimeType,
          byteLength: videoEvidence.byteLength,
          durationSec: videoEvidence.durationSec,
          base64Data: videoEvidence.base64Data,
          videoHashSha256: mintedReceipt.videoHashSha256 || videoEvidence.videoHashSha256,
        });
      }

      await createReceipt({ ...mintedReceipt, uid: user.uid });
      await createSubmission({
        uid: user.uid,
        challengeId: activeCurriculum.id,
        challengeTitle: activeCurriculum.title,
        domain: activeCurriculum.domain,
        checkType: activeCurriculum.checkType,
        finalCode: draftText,
        explanationText: explanationTrimmed,
        curveballQuestion: curveballQuestion || undefined,
        telemetry: telemetrySnapshot,
        score: mintedReceipt.score,
        status: 'attested',
        videoEvidenceId: videoEvidenceId || undefined,
      });

      addCreatedReceipt(mintedReceipt);
      await refreshUserReceipts(user.uid);
      setSealStage('done');
      navigate(`/receipt/${encodeURIComponent(mintedReceipt.serialNumber)}`);
    } catch (err) {
      setSealStage('error');
      setSealError(
        err instanceof Error ? err.message : 'Unable to seal and save submission to Cloud Firestore.'
      );
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12">
      {/* Page Title Bar */}
      <div className="pb-6 border-b border-[#D6D1C7] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#C83E2B]">
            {selectedDomain} Track · Unified 3-Layer Verification Studio
          </p>
          <h1 className="font-display text-4xl text-[#181817] mt-1.5">
            {selectedDomain} Proof-of-Work Checks
          </h1>
          <p className="text-[13.5px] text-[#5C5852] mt-1.5 max-w-[65ch]">
            Every check produces a stackable, tamper-evident transcript binding output proof, process telemetry, and a targeted defense walkthrough.
          </p>
        </div>
        <p className="font-mono text-[11px] text-[#5C5852] shrink-0">
          {user
            ? `Signed in as ${profile?.displayName || user.displayName}`
            : 'Sign in required to save transcripts'}
        </p>
      </div>

      {/* Compact 3-Step Adaptive Progress Guide */}
      {activeCurriculum && (
        <nav
          aria-label="Workspace 3-step progress guide"
          className="mt-6 grid grid-cols-1 md:grid-cols-3 border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] divide-y md:divide-y-0 md:divide-x divide-[#D6D1C7]"
        >
          {stepStatuses.map((step) => {
            const stateClass = step.done
              ? 'bg-[#EFF4F1]/75 text-[#1F513B]'
              : step.active
                ? 'bg-[#ECE8DF]/80 text-[#181817]'
                : 'text-[#5C5852] hover:bg-[#ECE8DF]/40';
            return (
              <button
                key={step.num}
                type="button"
                onClick={() =>
                  step.targetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }
                className={`px-4 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer ${stateClass}`}
              >
                <span
                  className={`mt-0.5 w-6 h-6 shrink-0 rounded-[2px] border font-mono text-[11px] font-semibold flex items-center justify-center ${
                    step.done
                      ? 'border-[#1F513B] bg-[#1F513B] text-[#F6F4EF]'
                      : step.active
                        ? 'border-[#C83E2B] bg-[#C83E2B] text-[#F6F4EF]'
                        : 'border-[#D6D1C7] bg-[#F6F4EF] text-[#5C5852]'
                  }`}
                >
                  {step.done ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : step.num}
                </span>
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5C5852]">
                    Step {step.num}{' '}
                    <span
                      className={`ml-1 font-semibold ${
                        step.done ? 'text-[#1F513B]' : step.active ? 'text-[#C83E2B]' : ''
                      }`}
                    >
                      · {step.meta}
                    </span>
                  </p>
                  <p className="text-[12.5px] font-medium leading-snug text-[#181817] mt-0.5">
                    {step.label}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>
      )}

      {catalogError && (
        <div className="mt-6 p-4 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] text-[13px] text-[#7E2317]">
          {catalogError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#D6D1C7]">
        {/* Left Rail (3 cols): Filtered strictly to selectedDomain */}
        <aside className="lg:col-span-3 lg:border-r border-[#D6D1C7] divide-y divide-[#D6D1C7]">
          {catalogLoading && filteredCurricula.length === 0 ? (
            <div className="py-8 pr-5 text-sm text-[#5C5852]">Loading {selectedDomain} roles…</div>
          ) : filteredCurricula.length === 0 ? (
            <div className="py-8 pr-5 space-y-3 text-sm text-[#5C5852]">
              <p>No {selectedDomain} roles published yet.</p>
              <Link to="/review" className="text-[#C83E2B] underline underline-offset-4 text-[12px]">
                Generate one in Reviewer Desk →
              </Link>
            </div>
          ) : (
            filteredCurricula.map((item, idx) => {
              const active = activeCurriculum?.id === item.id;
              const isCompleted = completedTitlesSet.has(item.title);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectCurriculum(item.id)}
                  className={`w-full text-left py-6 px-4 transition-colors cursor-pointer ${
                    active ? 'bg-[#ECE8DF]' : 'hover:bg-[#ECE8DF]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#5C5852]">
                    <span className="tabular-nums text-[#C83E2B] font-semibold">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="whitespace-nowrap">
                      {item.checkType === 'code_and_video' ? 'CODE' : 'CASE'} · {item.estimatedMinutes}m
                    </span>
                  </div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#5C5852] mt-2">
                    {item.roleTitle}
                  </p>
                  <h2 className="font-display text-[20px] leading-snug text-[#181817] mt-1">
                    {item.title}
                  </h2>
                  {item.isAiGenerated && (
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#C83E2B] mt-2">
                      Recruiter Custom Blueprint
                    </p>
                  )}
                  {isCompleted && (
                    <p className="font-mono text-[10px] font-semibold tracking-[0.08em] uppercase text-[#1F513B] mt-2">
                      Transcript Recorded
                    </p>
                  )}
                </button>
              );
            })
          )}
        </aside>

        {/* Main Workbench (9 cols) */}
        <section className="lg:col-span-9 py-8 lg:pl-10 space-y-6">
          {!activeCurriculum ? (
            <p className="text-sm text-[#5C5852]">
              Select a role check from the left rail or switch tracks in the header.
            </p>
          ) : (
            <>
              {/* A. Role Brief & Industry Skills */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-mono text-[11px] tracking-[0.08em] uppercase text-[#5C5852]">
                    {activeCurriculum.domain} · {activeCurriculum.roleTitle} ·{' '}
                    {activeCurriculum.difficulty} ·{' '}
                    {activeCurriculum.checkType === 'code_and_video'
                      ? 'Code + Video Defense'
                      : 'Case Brief + Video Defense'}
                  </p>
                  {completedTitlesSet.has(activeCurriculum.title) && (
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1F513B]">
                      Prior Transcript Found
                    </span>
                  )}
                </div>
                <h2 className="font-display text-3xl sm:text-[34px] leading-tight text-[#181817]">
                  {activeCurriculum.title}
                </h2>
                <p className="text-[14.5px] leading-[1.68] text-[#5C5852] max-w-[70ch]">
                  {activeCurriculum.taskBrief}
                </p>

                {/* Industry Skill Line */}
                <p className="font-mono text-[11px] text-[#181817] pt-1">
                  <span className="text-[#5C5852] uppercase tracking-[0.08em] mr-2">
                    Target Skills:
                  </span>
                  {activeCurriculum.industrySkills.join(' · ')}
                </p>
              </div>

              {/* 3-Milestone Roadmap Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] divide-y sm:divide-y-0 sm:divide-x divide-[#D6D1C7]">
                {activeCurriculum.roadmap.map((step, i) => (
                  <div key={step.stage} className="p-4 space-y-1">
                    <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.08em]">
                      <span className={i === 2 ? 'text-[#1F513B] font-semibold' : 'text-[#C83E2B]'}>
                        0{i + 1} · {step.stage}
                      </span>
                      <span className="text-[#5C5852] tabular-nums">{step.estimatedHours}h</span>
                    </div>
                    <p className="text-[13px] font-medium text-[#181817]">{step.title}</p>
                    <p className="text-[12px] text-[#5C5852] leading-snug">{step.outcome}</p>
                  </div>
                ))}
              </div>

              {/* Layer 2 — Live Process Telemetry Strip */}
              <div
                aria-label="Recorded process telemetry"
                className="py-2.5 border-y border-[#D6D1C7] font-mono text-[11px] sm:text-[11.5px] tracking-[0.05em] text-[#181817] flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums"
              >
                <span className="text-[#5C5852]">LAYER 2 PROCESS:</span>
                <span>ELAPSED {formatClock(telemetry.elapsedSeconds)}</span>
                <span aria-hidden="true" className="text-[#5C5852]">·</span>
                <span>EDITS {telemetry.editCount}</span>
                <span aria-hidden="true" className="text-[#5C5852]">·</span>
                <span>{isCodeMode ? `TEST RUNS ${telemetry.testRuns}` : `DRAFT CHARS ${draftText.length}`}</span>
                <span aria-hidden="true" className="text-[#5C5852]">·</span>
                <span>
                  PASTES {telemetry.pasteEvents}
                  {telemetry.pastedChars > 0 ? ` (${telemetry.pastedChars} chars)` : ''}
                </span>
              </div>

              {/* Layer 1 — Adaptive Output Proof (Code VM vs. Structured Case Editor) */}
              <div ref={editorSectionRef} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#181817]">
                      Layer 1 · {isCodeMode ? 'Code Output Proof (Node VM)' : 'Structured Case / Critique Proof'}
                    </span>
                    <button
                      type="button"
                      onClick={handleResetStarter}
                      className="px-2.5 py-1 text-[11.5px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] cursor-pointer"
                    >
                      Reset Template
                    </button>
                  </div>

                  {isCodeMode && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      {testSummary && !runningTests && (
                        <button
                          type="button"
                          onClick={() => revealTestConsole()}
                          className={`px-2.5 py-1 font-mono text-[11px] font-semibold border rounded-[2px] tabular-nums cursor-pointer ${
                            allTestsPassed
                              ? 'border-[#1F513B] bg-[#EFF4F1] text-[#1F513B]'
                              : 'border-[#C83E2B] bg-[#FBECE9] text-[#C83E2B]'
                          }`}
                        >
                          {testSummary.passed}/{testSummary.total} Passing
                        </button>
                      )}
                      {testError && !runningTests && (
                        <span className="px-2.5 py-1 font-mono text-[11px] font-semibold border border-[#C83E2B] bg-[#FBECE9] text-[#7E2317] rounded-[2px]">
                          Test Error
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRunTests()}
                        disabled={runningTests || isBusy}
                        className="inline-flex items-center gap-2 px-4 py-1.5 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2F2E2C] whitespace-nowrap cursor-pointer disabled:opacity-65"
                      >
                        {runningTests && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                        {runningTests ? 'Running Tests…' : 'Run Tests'}
                      </button>
                    </div>
                  )}
                </div>

                {isCodeMode ? (
                  <>
                    <CodeEditor
                      value={draftText}
                      onChange={handleDraftChange}
                      onPasteChars={(count) => telemetry.recordPaste(count)}
                      ariaLabel={`Code editor for ${activeCurriculum.title}`}
                    />
                    <p className="font-mono text-[10.5px] text-[#5C5852]">
                      Tab inserts 2 spaces · Executes server-side in an isolated Node VM sandbox (1500ms timeout, zero filesystem/network access).
                    </p>
                  </>
                ) : (
                  <>
                    <textarea
                      rows={13}
                      value={draftText}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text');
                        if (pasted.length >= 40) telemetry.recordPaste(pasted.length);
                      }}
                      aria-label={`Case editor for ${activeCurriculum.title}`}
                      placeholder="Draft your structured plan, critique, or strategy brief…"
                      className="w-full p-4 text-[13.5px] leading-[1.65] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[3px] text-[#181817] resize-y focus:bg-[#FDFCF9]"
                    />
                    <p className="font-mono text-[10.5px] text-[#5C5852]">
                      Graded server-side against the 4-point role rubric below via Gemini (store: false). Pasting large blocks is noted on your process trace.
                    </p>
                  </>
                )}
              </div>

              {/* Visible Test Results Console (Code Mode) OR Interactive 4-Point Rubric Ledger (Case Mode) */}
              {isCodeMode ? (
                <div
                  ref={testConsoleRef}
                  role="region"
                  aria-live="polite"
                  aria-label="Test Results Console"
                  className={`border rounded-[3px] bg-[#FBFAF6] transition-colors ${
                    testRunPulse
                      ? 'border-2 border-[#C83E2B]'
                      : allTestsPassed
                        ? 'border-[#1F513B]'
                        : testSummary || testError
                          ? 'border-[#181817]'
                          : 'border-[#D6D1C7]'
                  }`}
                >
                  <div className="px-4 py-2.5 border-b border-[#D6D1C7] bg-[#F2EFE8] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#181817]">
                        Test Results Console
                      </h3>
                      {runningTests ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#C83E2B] font-semibold">
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          Executing sandbox…
                        </span>
                      ) : testSummary ? (
                        <span
                          className={`font-mono text-[11px] font-semibold px-2 py-0.5 border rounded-[2px] tabular-nums ${
                            allTestsPassed
                              ? 'border-[#1F513B] bg-[#EFF4F1] text-[#1F513B]'
                              : 'border-[#C83E2B] bg-[#FBECE9] text-[#C83E2B]'
                          }`}
                        >
                          {testSummary.passed}/{testSummary.total} Passing
                          {typeof testSummary.executionMs === 'number'
                            ? ` · ${testSummary.executionMs}ms`
                            : ''}
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-[#5C5852]">
                          Click Run Tests to inspect output
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      {lastTestRunAt && !runningTests && (
                        <span className="font-mono text-[10px] text-[#5C5852] tabular-nums">
                          Last run {lastTestRunAt}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setTestConsoleExpanded((v) => !v)}
                        className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#181817] underline cursor-pointer"
                      >
                        {testConsoleExpanded || testSummary || testError ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>

                  {testError && (
                    <div
                      role="alert"
                      className="p-4 border-b border-[#D6D1C7] bg-[#FBECE9] text-[12.5px] text-[#7E2317] font-mono break-words flex flex-wrap items-center justify-between gap-3"
                    >
                      <span>Test execution error: {testError}</span>
                      <button
                        type="button"
                        onClick={() => void handleRunTests()}
                        className="px-2.5 py-1 text-[11px] uppercase border border-[#C83E2B] bg-[#F6F4EF] text-[#7E2317] rounded-[2px] cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {testSummary?.runtimeError && (
                    <div className="p-4 border-b border-[#D6D1C7] bg-[#FBECE9] text-[12.5px] text-[#7E2317] font-mono break-words">
                      Syntax / runtime error: {testSummary.runtimeError}
                    </div>
                  )}

                  {(testConsoleExpanded || Boolean(testSummary) || runningTests || !testError) && (
                    <>
                      {!testSummary ? (
                        <ul className="divide-y divide-[#D6D1C7]">
                          {(activeCurriculum.testCases || []).map((tc) => (
                            <li key={tc.name} className="px-4 py-3.5 flex items-baseline justify-between gap-4">
                              <div>
                                <p className="text-[13px] font-medium text-[#181817]">{tc.name}</p>
                                <p className="text-[12px] text-[#5C5852] mt-0.5">{tc.description}</p>
                              </div>
                              <span className="font-mono text-[11px] text-[#5C5852] shrink-0">
                                {runningTests ? 'RUNNING…' : 'PENDING'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <ul className="divide-y divide-[#D6D1C7]">
                          {testSummary.results.map((result, idx) => (
                            <li
                              key={`${idx}-${result.name}`}
                              className={`px-4 py-3.5 space-y-1.5 ${
                                result.passed ? 'bg-[#EFF4F1]/35' : 'bg-[#FBECE9]/35'
                              }`}
                            >
                              <div className="flex items-baseline justify-between gap-4">
                                <p className="text-[13px] font-medium text-[#181817]">
                                  <span className="font-mono text-[11px] text-[#5C5852] mr-2 tabular-nums">
                                    0{idx + 1}
                                  </span>
                                  {result.name}
                                </p>
                                <span
                                  className={`font-mono text-[10.5px] font-semibold tracking-[0.08em] px-2 py-0.5 border rounded-[2px] shrink-0 ${
                                    result.passed
                                      ? 'border-[#1F513B] bg-[#EFF4F1] text-[#1F513B]'
                                      : 'border-[#C83E2B] bg-[#FBECE9] text-[#C83E2B]'
                                  }`}
                                >
                                  {result.passed ? 'PASS' : 'FAIL'}
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-[#5C5852] pl-6">
                                <p className="break-words">
                                  <span className="text-[#181817] font-medium">Expected:</span>{' '}
                                  {result.expected}
                                </p>
                                <p className="break-words">
                                  <span className="text-[#181817] font-medium">Actual:</span>{' '}
                                  {result.actual}
                                </p>
                              </div>
                              {result.error && (
                                <p className="font-mono text-[11px] text-[#C83E2B] break-words pl-6">
                                  Error: {result.error}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div
                  ref={rubricSectionRef}
                  className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px]"
                >
                  <div className="px-4 py-2.5 border-b border-[#D6D1C7] bg-[#F2EFE8] flex items-center justify-between gap-3">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#181817]">
                      4-Point Role Grading Rubric (Self-Check)
                    </h3>
                    <span className="font-mono text-[11px] text-[#5C5852] tabular-nums">
                      {checkedRubric.length}/{totalRubricItems} reviewed · Graded on submit
                    </span>
                  </div>
                  <ul className="divide-y divide-[#D6D1C7]">
                    {activeCurriculum.rubric.map((r) => {
                      const isChecked = checkedRubric.includes(r.criterion);
                      return (
                        <li key={r.criterion}>
                          <label className="px-4 py-3 flex items-start justify-between gap-4 cursor-pointer hover:bg-[#ECE8DF]/40">
                            <div className="flex items-start gap-3">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() =>
                                  setCheckedRubric((prev) =>
                                    prev.includes(r.criterion)
                                      ? prev.filter((item) => item !== r.criterion)
                                      : [...prev, r.criterion]
                                  )
                                }
                                className="mt-1 accent-[#1F513B] cursor-pointer"
                              />
                              <div>
                                <p className="text-[13px] font-medium text-[#181817]">
                                  {r.criterion}
                                </p>
                                <p className="text-[12px] text-[#5C5852] mt-0.5">{r.guidance}</p>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] font-semibold text-[#181817] shrink-0 tabular-nums">
                              {r.maxPoints} pts
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Layer 3 — Defense Proof: Targeted Curveball Question */}
              <div
                ref={defenseSectionRef}
                className="border border-[#181817] bg-[#ECE8DF]/75 rounded-[3px] p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#C83E2B]">
                      Layer 3 · Defense Proof (Curveball Follow-Up)
                    </p>
                    <p className="text-[13px] text-[#181817] mt-0.5">
                      Generate 1 follow-up question tailored to your actual {isCodeMode ? 'code' : 'case brief'}, then answer it in your short video walkthrough below.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={curveballLoading || isBusy}
                    onClick={() => void handleGenerateCurveball()}
                    className="px-4 py-2 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2F2E2C] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55"
                  >
                    {curveballLoading
                      ? 'Analyzing Draft…'
                      : curveballQuestion
                        ? 'Regenerate Question'
                        : 'Generate Defense Question'}
                  </button>
                </div>

                {curveballError && (
                  <p className="p-3 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] font-mono text-[11.5px] text-[#7E2317]">
                    {curveballError}
                  </p>
                )}

                {curveballQuestion && (
                  <div className="p-4 border border-[#1F513B] bg-[#EFF4F1] rounded-[2px] space-y-1">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#1F513B]">
                      Answer This On Video · Focus: {curveballFocus}
                    </p>
                    <p className="font-display text-[22px] leading-snug text-[#181817]">
                      &ldquo;{curveballQuestion}&rdquo;
                    </p>
                  </div>
                )}
              </div>

              {/* Explanation + Video Evidence Grid */}
              <div ref={explanationSectionRef} className="grid grid-cols-1 xl:grid-cols-12 gap-6 pt-1">
                <div className="xl:col-span-6 space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <label
                      htmlFor="explain-fix-textarea"
                      className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#181817]"
                    >
                      Human 1-Sentence Explanation (Required)
                    </label>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        explanationReady ? 'text-[#1F513B] font-semibold' : 'text-[#5C5852]'
                      }`}
                    >
                      {explanationTrimmed.length}/15+ chars
                    </span>
                  </div>
                  <textarea
                    id="explain-fix-textarea"
                    rows={5}
                    value={explanation}
                    onChange={(e) => setExplanation(e.target.value)}
                    placeholder={
                      isCodeMode
                        ? 'In 1–2 sentences, explain the root cause and why your fix prevents failure.'
                        : 'In 1–2 sentences, summarize the core trade-off behind your top recommendation.'
                    }
                    className="w-full p-3.5 text-[13.5px] leading-[1.6] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[3px] text-[#181817] resize-y focus:bg-[#FDFCF9]"
                  />
                  <p className="text-[12px] text-[#5C5852]">
                    Hashed into your Stackable Proof-of-Work Transcript. Raw code and raw video stay private from public `/verify` pages.
                  </p>
                </div>

                <div className="xl:col-span-6">
                  <VideoEvidenceRecorder
                    value={videoEvidence}
                    onChange={setVideoEvidence}
                    disabled={isBusy}
                  />
                </div>
              </div>

              {/* Sign-In Prompt Banner */}
              {showSignInPrompt && !user && (
                <div className="border-2 border-[#C83E2B] bg-[#FBECE9] rounded-[3px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#7E2317]">
                      Google Sign-In Required to Persist Transcript
                    </p>
                    <p className="text-[13px] text-[#181817]">
                      Sign in with Google so your ECDSA P-256 transcript, telemetry, and video evidence chunks save to Cloud Firestore.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await signInWithGoogle();
                      setShowSignInPrompt(false);
                    }}
                    className="px-4 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                </div>
              )}

              {/* Readiness Checklist + Submit CTA */}
              <div className="pt-5 border-t border-[#D6D1C7] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11.5px]">
                  <li className={draftReady ? 'text-[#1F513B] font-semibold' : 'text-[#5C5852]'}>
                    {draftReady ? '✓' : '○'} {isCodeMode ? 'Code & Unit Tests' : 'Case Deliverable'}
                  </li>
                  <li className={explanationReady ? 'text-[#1F513B] font-semibold' : 'text-[#5C5852]'}>
                    {explanationReady ? '✓' : '○'} 1-Sentence Explanation
                  </li>
                  <li className={curveballQuestion ? 'text-[#1F513B] font-semibold' : 'text-[#5C5852]'}>
                    {curveballQuestion ? '✓' : '○'} Defense Question
                  </li>
                  <li className={videoEvidence ? 'text-[#1F513B] font-semibold' : 'text-[#5C5852]'}>
                    {videoEvidence
                      ? `✓ Video Proof (${Math.round(videoEvidence.byteLength / 1024)} KB)`
                      : '○ Video Proof (recommended)'}
                  </li>
                </ul>

                <button
                  type="button"
                  onClick={() => void handleSealAndSubmit()}
                  disabled={isBusy}
                  className="px-6 py-3 text-[13px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? 'Sealing Transcript…' : 'Submit & Seal Transcript'}
                </button>
              </div>

              {/* Seal Stage Progress */}
              {sealStage !== 'idle' && (
                <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-5 space-y-3">
                  <ol className="space-y-1.5 font-mono text-[11.5px]">
                    <li className={sealStage === 'testing' ? 'text-[#C83E2B] font-semibold' : 'text-[#1F513B]'}>
                      01 {isCodeMode ? 'Running unit tests in isolated Node VM' : 'Preparing written case for rubric evaluation'}
                    </li>
                    <li className={sealStage === 'hashing' ? 'text-[#C83E2B] font-semibold' : sealStage === 'testing' ? 'text-[#5C5852]' : 'text-[#1F513B]'}>
                      02 Computing SHA-256 commitments (output, telemetry, defense, video)
                    </li>
                    <li className={sealStage === 'evaluating' ? 'text-[#C83E2B] font-semibold' : sealStage === 'error' ? 'text-[#C83E2B]' : sealStage === 'recording' || sealStage === 'done' ? 'text-[#1F513B]' : 'text-[#5C5852]'}>
                      03 Grading &amp; signing receipt with ECDSA P-256 (/api/tee/evaluate)
                    </li>
                    <li className={sealStage === 'recording' ? 'text-[#C83E2B] font-semibold' : sealStage === 'done' ? 'text-[#1F513B]' : 'text-[#5C5852]'}>
                      04 Persisting immutable transcript &amp; video chunks to Cloud Firestore
                    </li>
                  </ol>

                  {sealError && (
                    <div className="p-3 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] font-mono text-[12px] text-[#7E2317]">
                      {sealError}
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
