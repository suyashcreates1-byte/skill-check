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
  const [curveballSource, setCurveballSource] = useState<'gemini' | 'fallback' | null>(null);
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
    setCurveballSource(null);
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

  const stepStatuses = useMemo(() => {
    const step1Done = isCodeMode ? allTestsPassed : draftReady;
    const step2Done = isCodeMode ? explanationReady : rubricStepDone;
    const step3Done = Boolean(curveballQuestion && videoEvidence);

    const activeStep = !step1Done ? 1 : !step2Done ? 2 : !step3Done ? 3 : 0;

    return isCodeMode
      ? [
          {
            num: 1,
            label: 'Diagnose & pass all tests',
            done: step1Done,
            active: activeStep === 1,
            meta: testSummary
              ? `${testSummary.passed}/${testSummary.total} passing`
              : runningTests
                ? 'Running'
                : 'Not run',
            targetRef: testSummary ? testConsoleRef : editorSectionRef,
          },
          {
            num: 2,
            label: 'Write your explanation',
            done: step2Done,
            active: activeStep === 2,
            meta: explanationReady ? 'Ready' : `${explanationTrimmed.length}/15+ chars`,
            targetRef: explanationSectionRef,
          },
          {
            num: 3,
            label: 'Answer defense & record video',
            done: step3Done,
            active: activeStep === 3,
            meta: step3Done
              ? 'Ready to seal'
              : curveballQuestion
                ? 'Record video'
                : videoEvidence
                  ? 'Generate question'
                  : 'Pending',
            targetRef: defenseSectionRef,
          },
        ]
      : [
          {
            num: 1,
            label: 'Write your structured brief',
            done: step1Done,
            active: activeStep === 1,
            meta: draftReady ? `${draftText.trim().length} chars` : `${draftText.trim().length}/80+ chars`,
            targetRef: editorSectionRef,
          },
          {
            num: 2,
            label: 'Review against role rubric',
            done: step2Done,
            active: activeStep === 2,
            meta: `${checkedRubric.length}/${totalRubricItems} checked`,
            targetRef: rubricSectionRef,
          },
          {
            num: 3,
            label: 'Answer defense & record video',
            done: step3Done,
            active: activeStep === 3,
            meta: step3Done
              ? 'Ready to seal'
              : curveballQuestion
                ? 'Record video'
                : videoEvidence
                  ? 'Generate question'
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
    setCurveballSource(null);
    setCurveballError(null);
    setSealStage('idle');
    setSealError(null);
    resetTelemetry(activeCurriculum.testCases?.length || activeCurriculum.rubric.length || 4);
  };

  const revealTestConsole = () => {
    setTestConsoleExpanded(true);
    setTestRunPulse(true);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setTestRunPulse(false), 1600);
    requestAnimationFrame(() => {
      testConsoleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const executeWorkerTests = async (): Promise<ChallengeTestSummary> => {
    if (!activeCurriculum) throw new Error('Select a role check first.');
    return new Promise<ChallengeTestSummary>((resolve, reject) => {
      const worker = new Worker(
        new URL('../workers/testRunner.worker.ts', import.meta.url),
        { type: 'module' }
      );
      let settled = false;

      const finish = (cb: () => void) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        worker.terminate();
        cb();
      };

      const timer = window.setTimeout(() => {
        finish(() => {
          reject(
            new Error(
              'Test execution timed out after 3 seconds and the worker was terminated. Check for an infinite loop.'
            )
          );
        });
      }, 3000);

      worker.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
        const payload = event.data;
        if (!payload || payload.ok === false) {
          const msg =
            (payload && typeof payload.error === 'string' && payload.error) ||
            'Browser test worker reported an error.';
          finish(() => reject(new Error(msg)));
          return;
        }

        const rawResults = Array.isArray(payload.results)
          ? (payload.results as ChallengeTestSummary['results'])
          : [];
        const passedCount =
          typeof payload.passedCount === 'number'
            ? payload.passedCount
            : rawResults.filter((r) => Boolean(r?.passed)).length;
        const totalCount =
          typeof payload.totalCount === 'number' && payload.totalCount > 0
            ? payload.totalCount
            : rawResults.length || activeCurriculum.testCases?.length || 1;
        const runtimeError =
          typeof payload.runtimeError === 'string' && payload.runtimeError.trim()
            ? payload.runtimeError.trim()
            : undefined;

        finish(() =>
          resolve({
            passed: passedCount,
            total: totalCount,
            executionMs:
              typeof payload.executionMs === 'number' ? payload.executionMs : undefined,
            results: rawResults,
            runtimeError,
            selfRunUnverified: true,
          })
        );
      };

      worker.onerror = (event: ErrorEvent) => {
        finish(() =>
          reject(new Error(event.message || 'Browser test worker crashed during execution.'))
        );
      };

      worker.postMessage({
        challengeId: activeCurriculum.id,
        code: draftText,
        testCases: activeCurriculum.testCases || [],
      });
    });
  };

  const handleRunTests = async () => {
    if (!activeCurriculum || !isCodeMode || runningTests) return;
    setRunningTests(true);
    setTestError(null);
    setSealError(null);
    setTestConsoleExpanded(true);
    try {
      const summary = await executeWorkerTests();
      setTestSummary(summary);
      setLastTestRunAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      telemetry.recordTestRun(summary.passed, summary.total);
      revealTestConsole();
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Unable to execute tests in browser worker.');
      revealTestConsole();
    } finally {
      setRunningTests(false);
    }
  };

  const handleGenerateCurveball = async () => {
    if (!activeCurriculum) return;
    if (!user) {
      setShowSignInPrompt(true);
      setCurveballError('Sign in with Google to generate a targeted defense question.');
      return;
    }
    setCurveballLoading(true);
    setCurveballError(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 13000);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/workspace/curveball', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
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
        source?: 'gemini' | 'fallback';
        error?: string;
      } | null;

      if (!response.ok || !body?.question) {
        throw new Error(body?.error || `Defense question request failed (HTTP ${response.status}).`);
      }

      setCurveballQuestion(body.question);
      setCurveballFocus(body.focusArea || 'Defense Check');
      setCurveballSource(body.source === 'fallback' ? 'fallback' : 'gemini');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setCurveballError('Defense question request timed out after 13s. Click Retry.');
      } else {
        setCurveballError(
          err instanceof Error ? err.message : 'Could not generate defense question.'
        );
      }
    } finally {
      window.clearTimeout(timer);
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
          ? 'Enter your implementation code before submitting.'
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
          const ran = await executeWorkerTests();
          setTestSummary(ran);
          passed = ran.passed;
          total = Math.max(1, ran.total || activeCurriculum.testCases?.length || 1);
          telemetry.recordTestRun(passed, total);
          autoRanTests = true;
        } finally {
          setRunningTests(false);
        }
      }

      const studentName = profile?.displayName || user.displayName || 'Verified Candidate';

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
        const idToken = await user.getIdToken();
        const response = await fetch('/api/tee/evaluate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            challengeId: activeCurriculum.id,
            challengeTitle: activeCurriculum.title,
            domain: activeCurriculum.domain,
            checkType: activeCurriculum.checkType,
            taskBrief: activeCurriculum.taskBrief,
            rubric: activeCurriculum.rubric,
            curveballQuestion: curveballQuestion || undefined,
            studentName,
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
      <div className="pb-6 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-medium text-[#C6FF4D]">
            {selectedDomain} Track · Verification Studio
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F5F5F5] mt-1.5">
            {selectedDomain} Proof-of-Work Checks
          </h1>
          <p className="text-[14px] text-[#A4A8B0] mt-2 max-w-[65ch]">
            Every check produces a tamper-evident credential binding output proof, process telemetry, and a targeted defense walkthrough
          </p>
        </div>
        <p className="text-[12px] text-[#A4A8B0] shrink-0">
          {user
            ? `Signed in as ${profile?.displayName || user.displayName}`
            : 'Sign in required to save credentials'}
        </p>
      </div>

      {/* Compact 3-Step Adaptive Progress Guide */}
      {activeCurriculum && (
        <nav
          aria-label="Workspace 3-step progress guide"
          className="mt-6 grid grid-cols-1 md:grid-cols-3 glass-panel rounded-[10px] divide-y md:divide-y-0 md:divide-x divide-white/[0.08] overflow-hidden"
        >
          {stepStatuses.map((step) => {
            const stateClass = step.done
              ? 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.11]'
              : step.active
                ? 'bg-[#C6FF4D]/[0.06] hover:bg-[#C6FF4D]/[0.09]'
                : 'hover:bg-white/[0.03]';
            return (
              <button
                key={step.num}
                type="button"
                onClick={() =>
                  step.targetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }
                className={`px-4 py-3.5 text-left flex items-start gap-3 transition-colors cursor-pointer ${stateClass}`}
              >
                <span
                  className={`mt-0.5 w-6 h-6 shrink-0 rounded-[6px] border font-mono text-[11px] font-semibold flex items-center justify-center ${
                    step.done
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                      : step.active
                        ? 'border-[#C6FF4D] bg-[#C6FF4D] text-[#08090B]'
                        : 'border-white/[0.14] bg-white/[0.04] text-[#A4A8B0]'
                  }`}
                >
                  {step.done ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : step.num}
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] text-[#A4A8B0]">
                    Step {step.num}{' '}
                    <span
                      className={`ml-1 font-mono font-medium ${
                        step.done ? 'text-emerald-300' : step.active ? 'text-[#C6FF4D]' : 'text-[#A4A8B0]'
                      }`}
                    >
                      · {step.meta}
                    </span>
                  </p>
                  <p className="text-[13px] font-medium leading-snug text-[#F5F5F5] mt-0.5">
                    {step.label}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>
      )}

      {catalogError && (
        <div className="mt-6 p-4 border border-red-500/35 bg-red-950/45 rounded-[8px] text-[13px] text-red-200">
          {catalogError}
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Rail (3 cols) */}
        <aside className="lg:col-span-3 glass-panel rounded-[12px] divide-y divide-white/[0.08] overflow-hidden">
          {catalogLoading && filteredCurricula.length === 0 ? (
            <div className="p-6 text-sm text-[#A4A8B0]">Loading {selectedDomain} roles…</div>
          ) : filteredCurricula.length === 0 ? (
            <div className="p-6 space-y-3 text-sm text-[#A4A8B0]">
              <p>No {selectedDomain} roles published yet.</p>
              <Link to="/review" className="text-[#C6FF4D] hover:underline underline-offset-4 text-[12px]">
                Create one in Review Desk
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
                  className={`w-full text-left p-5 transition-colors cursor-pointer ${
                    active ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#A4A8B0]">
                    <span className={`tabular-nums font-semibold ${active ? 'text-[#C6FF4D]' : 'text-[#A4A8B0]'}`}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="whitespace-nowrap">
                      {item.checkType === 'code_and_video' ? 'CODE' : 'CASE'} · {item.estimatedMinutes}m
                    </span>
                  </div>
                  <p className="text-[11px] text-[#A4A8B0] mt-2">{item.roleTitle}</p>
                  <h2 className="text-[16px] font-semibold tracking-[-0.015em] leading-snug text-[#F5F5F5] mt-1">
                    {item.title}
                  </h2>
                  {item.isAiGenerated && (
                    <p className="text-[11px] font-medium text-[#C6FF4D] mt-2">
                      Custom Blueprint
                    </p>
                  )}
                  {isCompleted && (
                    <p className="text-[11px] font-medium text-emerald-300 mt-2">
                      Credential Recorded
                    </p>
                  )}
                </button>
              );
            })
          )}
        </aside>

        {/* Main Workbench (9 cols) */}
        <section className="lg:col-span-9 space-y-6">
          {!activeCurriculum ? (
            <div className="glass-panel rounded-[12px] p-8 text-sm text-[#A4A8B0]">
              Select a role check from the left rail or switch tracks in the top bar.
            </div>
          ) : (
            <>
              {/* A. Role Brief */}
              <div className="glass-panel rounded-[12px] p-6 sm:p-7 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[12px] text-[#A4A8B0]">
                    {activeCurriculum.domain} · {activeCurriculum.roleTitle} ·{' '}
                    {activeCurriculum.difficulty} ·{' '}
                    {activeCurriculum.checkType === 'code_and_video'
                      ? 'Code & Video Defense'
                      : 'Case Brief & Video Defense'}
                  </p>
                  {completedTitlesSet.has(activeCurriculum.title) && (
                    <span className="font-mono text-[11px] font-medium text-emerald-300">
                      Prior Credential Found
                    </span>
                  )}
                </div>
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.025em] leading-tight text-[#F5F5F5]">
                  {activeCurriculum.title}
                </h2>
                <p className="text-[14px] leading-[1.68] text-[#A4A8B0] max-w-[72ch]">
                  {activeCurriculum.taskBrief}
                </p>
                <p className="text-[12px] text-[#F5F5F5]/85 pt-1">
                  <span className="text-[#A4A8B0] mr-2">Focus areas:</span>
                  {activeCurriculum.industrySkills.join(' · ')}
                </p>

                {/* 3-Milestone Roadmap Strip */}
                <div className="pt-4 mt-2 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-3 gap-5">
                  {activeCurriculum.roadmap.map((step, i) => (
                    <div key={step.stage} className="space-y-1">
                      <div className="flex items-center justify-between font-mono text-[10.5px]">
                        <span className={i === 2 ? 'text-[#C6FF4D] font-medium' : 'text-[#A4A8B0]'}>
                          0{i + 1} · {step.stage}
                        </span>
                        <span className="text-[#A4A8B0] tabular-nums">{step.estimatedHours}h</span>
                      </div>
                      <p className="text-[13px] font-medium text-[#F5F5F5]">{step.title}</p>
                      <p className="text-[12px] text-[#A4A8B0] leading-snug">{step.outcome}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Layer 2 — Live Process Telemetry Strip */}
              <div
                aria-label="Recorded process telemetry"
                className="px-4 py-3 glass-panel rounded-[8px] font-mono text-[11.5px] text-[#F5F5F5] flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums"
              >
                <span className="text-[#A4A8B0]">Process Trace</span>
                <span>Elapsed {formatClock(telemetry.elapsedSeconds)}</span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span>Edits {telemetry.editCount}</span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span>{isCodeMode ? `Runs ${telemetry.testRuns}` : `Chars ${draftText.length}`}</span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span>
                  Pastes {telemetry.pasteEvents}
                  {telemetry.pastedChars > 0 ? ` (${telemetry.pastedChars} chars)` : ''}
                </span>
              </div>

              {/* Layer 1 — Code or Case Editor */}
              <div ref={editorSectionRef} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] font-semibold text-[#F5F5F5]">
                      {isCodeMode ? 'Implementation Editor' : 'Structured Case Brief'}
                    </span>
                    <button
                      type="button"
                      onClick={handleResetStarter}
                      className="px-2.5 py-1 text-[11.5px] font-medium border border-white/[0.12] bg-[#111318]/80 text-[#A4A8B0] rounded-[6px] hover:text-[#F5F5F5] hover:border-white/[0.25] transition-colors cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>

                  {isCodeMode && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      {testSummary && !runningTests && (
                        <button
                          type="button"
                          onClick={() => revealTestConsole()}
                          className={`px-2.5 py-1 font-mono text-[11px] font-semibold border rounded-[6px] tabular-nums cursor-pointer ${
                            allTestsPassed
                              ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300'
                              : 'border-red-400/40 bg-red-500/12 text-red-300'
                          }`}
                        >
                          {testSummary.passed}/{testSummary.total} Passing
                        </button>
                      )}
                      {testError && !runningTests && (
                        <span className="px-2.5 py-1 font-mono text-[11px] font-semibold border border-red-400/40 bg-red-500/12 text-red-300 rounded-[6px]">
                          Execution Error
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRunTests()}
                        disabled={runningTests || isBusy}
                        className="inline-flex items-center gap-2 px-4 py-1.5 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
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
                    <p className="font-mono text-[11px] text-[#A4A8B0]">
                      Tab inserts 2 spaces · Browser-Run Tests (Self-run, unverified) · 3s worker timeout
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
                      className="w-full p-4 text-[13.5px] leading-[1.65] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[8px] text-[#F5F5F5] resize-y focus:outline-none focus:border-[#C6FF4D]/50"
                    />
                    <p className="font-mono text-[11px] text-[#A4A8B0]">
                      Evaluated server-side against the role rubric with zero retention. Large pastes are recorded on your process trace
                    </p>
                  </>
                )}
              </div>

              {/* Test Results Console (NO hints, NO Expected values — only Name, PASS/FAIL, runtime ms, Actual/Error) */}
              {isCodeMode ? (
                <div
                  ref={testConsoleRef}
                  role="region"
                  aria-live="polite"
                  aria-label="Test Results Console"
                  className={`glass-panel rounded-[10px] overflow-hidden transition-colors ${
                    testRunPulse
                      ? 'border-[#C6FF4D]/60'
                      : allTestsPassed
                        ? 'border-emerald-400/35'
                        : testError
                          ? 'border-red-400/35'
                          : 'border-white/[0.08]'
                  }`}
                >
                  <div className="px-4 py-3 border-b border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
                        Test Results Console
                      </h3>
                      <span className="font-mono text-[10px] font-medium px-2 py-0.5 border border-amber-400/35 bg-amber-500/10 text-amber-200 rounded-[4px]">
                        Self-run (unverified)
                      </span>
                      {runningTests ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#C6FF4D]">
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          Executing…
                        </span>
                      ) : testSummary ? (
                        <span
                          className={`font-mono text-[11px] font-semibold px-2 py-0.5 border rounded-[4px] tabular-nums ${
                            allTestsPassed
                              ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300'
                              : 'border-red-400/40 bg-red-500/12 text-red-300'
                          }`}
                        >
                          {testSummary.passed}/{testSummary.total} Passing
                          {typeof testSummary.executionMs === 'number'
                            ? ` · ${testSummary.executionMs}ms`
                            : ''}
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-[#A4A8B0]">
                          Run tests to view output
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      {lastTestRunAt && !runningTests && (
                        <span className="font-mono text-[11px] text-[#A4A8B0] tabular-nums">
                          {lastTestRunAt}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setTestConsoleExpanded((v) => !v)}
                        className="font-mono text-[11px] text-[#A4A8B0] hover:text-[#F5F5F5] cursor-pointer"
                      >
                        {testConsoleExpanded || testSummary || testError ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>

                  {testError && (
                    <div
                      role="alert"
                      className="p-4 border-b border-white/[0.08] bg-red-950/45 text-[12px] text-red-200 font-mono break-words flex flex-wrap items-center justify-between gap-3"
                    >
                      <span>Execution error: {testError}</span>
                      <button
                        type="button"
                        onClick={() => void handleRunTests()}
                        className="px-2.5 py-1 text-[11px] border border-red-400/50 bg-[#111318] text-red-200 rounded-[4px] cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {testSummary?.runtimeError && (
                    <div className="p-4 border-b border-white/[0.08] bg-red-950/45 text-[12px] text-red-200 font-mono break-words">
                      Syntax / runtime error: {testSummary.runtimeError}
                    </div>
                  )}

                  {(testConsoleExpanded || Boolean(testSummary) || runningTests || !testError) && (
                    <>
                      {!testSummary ? (
                        <ul className="divide-y divide-white/[0.06]">
                          {(activeCurriculum.testCases || []).map((tc, idx) => (
                            <li key={tc.name} className="px-4 py-3.5 flex items-center justify-between gap-4">
                              <p className="text-[13px] font-medium text-[#F5F5F5]">
                                <span className="font-mono text-[11px] text-[#A4A8B0] mr-2.5 tabular-nums">
                                  0{idx + 1}
                                </span>
                                {tc.name}
                              </p>
                              <span className="font-mono text-[11px] text-[#A4A8B0] shrink-0">
                                {runningTests ? 'RUNNING' : 'PENDING'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <ul className="divide-y divide-white/[0.06]">
                          {testSummary.results.map((result, idx) => (
                            <li
                              key={`${idx}-${result.name}`}
                              className={`px-4 py-3.5 space-y-2 ${
                                result.passed ? 'bg-emerald-500/[0.04]' : 'bg-red-500/[0.05]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-4">
                                <p className="text-[13px] font-medium text-[#F5F5F5]">
                                  <span className="font-mono text-[11px] text-[#A4A8B0] mr-2.5 tabular-nums">
                                    0{idx + 1}
                                  </span>
                                  {result.name}
                                </p>
                                <div className="flex items-center gap-3 shrink-0">
                                  {typeof testSummary.executionMs === 'number' && (
                                    <span className="font-mono text-[11px] text-[#A4A8B0] tabular-nums">
                                      {testSummary.executionMs}ms
                                    </span>
                                  )}
                                  <span
                                    className={`font-mono text-[10.5px] font-semibold tracking-[0.06em] px-2 py-0.5 border rounded-[4px] ${
                                      result.passed
                                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                                        : 'border-red-400/40 bg-red-500/15 text-red-300'
                                    }`}
                                  >
                                    {result.passed ? 'PASS' : 'FAIL'}
                                  </span>
                                </div>
                              </div>
                              <div className="font-mono text-[11.5px] text-[#A4A8B0] pl-7 space-y-1">
                                <p className="break-words">
                                  <span className="text-[#F5F5F5]/80">Actual Output:</span>{' '}
                                  <span className="text-[#F5F5F5]">{result.actual}</span>
                                </p>
                                {result.error && (
                                  <p className="text-red-300 break-words">
                                    Error: {result.error}
                                  </p>
                                )}
                              </div>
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
                  className="glass-panel rounded-[10px] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-3">
                    <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
                      Role Evaluation Rubric
                    </h3>
                    <span className="font-mono text-[11px] text-[#A4A8B0] tabular-nums">
                      {checkedRubric.length}/{totalRubricItems} checked
                    </span>
                  </div>
                  <ul className="divide-y divide-white/[0.06]">
                    {activeCurriculum.rubric.map((r) => {
                      const isChecked = checkedRubric.includes(r.criterion);
                      return (
                        <li key={r.criterion}>
                          <label className="px-4 py-3.5 flex items-start justify-between gap-4 cursor-pointer hover:bg-white/[0.03] transition-colors">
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
                                className="mt-1 accent-[#C6FF4D] cursor-pointer"
                              />
                              <div>
                                <p className="text-[13px] font-medium text-[#F5F5F5]">
                                  {r.criterion}
                                </p>
                                <p className="text-[12px] text-[#A4A8B0] mt-0.5">{r.guidance}</p>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] font-medium text-[#F5F5F5] shrink-0 tabular-nums">
                              {r.maxPoints} pts
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Layer 3 — Defense Question */}
              <div
                ref={defenseSectionRef}
                className="glass-panel rounded-[10px] p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-[12px] font-medium text-[#C6FF4D]">
                      Defense Follow-Up
                    </p>
                    <p className="text-[13px] text-[#A4A8B0] mt-0.5">
                      Generate one targeted follow-up question from your actual {isCodeMode ? 'code' : 'case brief'}, then answer it on video below
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={curveballLoading || isBusy}
                    onClick={() => void handleGenerateCurveball()}
                    className="px-4 py-2 text-[12px] font-medium border border-white/[0.16] bg-[#0B0D11] text-[#F5F5F5] rounded-[6px] hover:border-[#C6FF4D]/55 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {curveballLoading
                      ? 'Analyzing Draft…'
                      : curveballQuestion
                        ? 'Regenerate Question'
                        : 'Generate Defense Question'}
                  </button>
                </div>

                {curveballError && (
                  <p className="p-3 border border-red-500/35 bg-red-950/45 rounded-[6px] font-mono text-[11.5px] text-red-200">
                    {curveballError}
                  </p>
                )}

                {curveballQuestion && (
                  <div className="p-4 border border-[#C6FF4D]/30 bg-[#C6FF4D]/[0.06] rounded-[8px] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <p className="font-mono font-medium text-[#C6FF4D]">
                        Focus: {curveballFocus}
                      </p>
                      {curveballSource && (
                        <span className="font-mono text-[10.5px] text-[#A4A8B0]">
                          {curveballSource === 'fallback' ? 'Track Prompt' : 'Live Generated'}
                        </span>
                      )}
                    </div>
                    <p className="text-[18px] sm:text-[19px] font-medium leading-snug text-[#F5F5F5]">
                      &ldquo;{curveballQuestion}&rdquo;
                    </p>
                  </div>
                )}
              </div>

              {/* Explanation + Video Evidence Grid */}
              <div ref={explanationSectionRef} className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                <div className="xl:col-span-6 glass-panel rounded-[10px] p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <label
                      htmlFor="explain-fix-textarea"
                      className="text-[13px] font-semibold text-[#F5F5F5]"
                    >
                      Written Explanation (Required)
                    </label>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        explanationReady ? 'text-emerald-300' : 'text-[#A4A8B0]'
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
                        ? 'Summarize the root cause and why your implementation resolves it'
                        : 'Summarize the core trade-off behind your primary recommendation'
                    }
                    className="w-full p-3.5 text-[13px] leading-[1.6] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5] resize-y focus:outline-none focus:border-[#C6FF4D]/50"
                  />
                  <p className="text-[12px] text-[#A4A8B0]">
                    Hashed into your credential. Raw source code and video remain private from public verification pages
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

              {/* Sign-In Prompt */}
              {showSignInPrompt && !user && (
                <div className="border border-amber-400/40 bg-amber-950/35 rounded-[10px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-[13px] font-semibold text-amber-200">
                      Sign in to persist your credential
                    </p>
                    <p className="text-[12.5px] text-[#A4A8B0]">
                      Sign in with Google so your ECDSA P-256 credential, process trace, and defense video save securely to Cloud Firestore
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await signInWithGoogle();
                      setShowSignInPrompt(false);
                    }}
                    className="px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                </div>
              )}

              {/* Readiness Checklist + Submit CTA */}
              <div className="glass-panel rounded-[10px] px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11.5px]">
                  <li className={draftReady ? 'text-emerald-300' : 'text-[#A4A8B0]'}>
                    {draftReady ? '✓' : '○'} {isCodeMode ? 'Implementation' : 'Case Brief'}
                  </li>
                  <li className={explanationReady ? 'text-emerald-300' : 'text-[#A4A8B0]'}>
                    {explanationReady ? '✓' : '○'} Explanation
                  </li>
                  <li className={curveballQuestion ? 'text-emerald-300' : 'text-[#A4A8B0]'}>
                    {curveballQuestion ? '✓' : '○'} Defense Question
                  </li>
                  <li className={videoEvidence ? 'text-emerald-300' : 'text-[#A4A8B0]'}>
                    {videoEvidence
                      ? `✓ Video (${Math.round(videoEvidence.byteLength / 1024)} KB)`
                      : '○ Video (optional)'}
                  </li>
                </ul>

                <button
                  type="button"
                  onClick={() => void handleSealAndSubmit()}
                  disabled={isBusy}
                  className="px-6 py-2.5 text-[13px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? 'Sealing Credential…' : 'Submit & Seal Credential'}
                </button>
              </div>

              {/* Seal Stage Progress */}
              {sealStage !== 'idle' && (
                <div className="glass-panel rounded-[10px] p-5 space-y-3">
                  <ol className="space-y-1.5 font-mono text-[11.5px]">
                    <li className={sealStage === 'testing' ? 'text-[#C6FF4D]' : 'text-emerald-300'}>
                      01 {isCodeMode ? 'Running browser tests (Self-run, unverified)' : 'Preparing brief for rubric evaluation'}
                    </li>
                    <li className={sealStage === 'hashing' ? 'text-[#C6FF4D]' : sealStage === 'testing' ? 'text-[#A4A8B0]' : 'text-emerald-300'}>
                      02 Computing SHA-256 commitments
                    </li>
                    <li className={sealStage === 'evaluating' ? 'text-[#C6FF4D]' : sealStage === 'error' ? 'text-red-300' : sealStage === 'recording' || sealStage === 'done' ? 'text-emerald-300' : 'text-[#A4A8B0]'}>
                      03 Signing credential with ECDSA P-256
                    </li>
                    <li className={sealStage === 'recording' ? 'text-[#C6FF4D]' : sealStage === 'done' ? 'text-emerald-300' : 'text-[#A4A8B0]'}>
                      04 Saving immutable credential to Cloud Firestore
                    </li>
                  </ol>

                  {sealError && (
                    <div className="p-3 border border-red-500/35 bg-red-950/45 rounded-[6px] font-mono text-[12px] text-red-200">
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
