import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProcessTelemetry, TelemetryMilestone } from '../types/skillcheck';

export function useProcessTelemetry() {
  const [started, setStarted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [editCount, setEditCount] = useState(0);
  const [pasteEvents, setPasteEvents] = useState(0);
  const [pastedChars, setPastedChars] = useState(0);
  const [testRuns, setTestRuns] = useState(0);
  const [milestones, setMilestones] = useState<TelemetryMilestone[]>([]);

  const elapsedRef = useRef(0);
  const startedRef = useRef(false);
  const editDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEditSnapshotRef = useRef<number>(-20);
  const lastTestCountsRef = useRef<{ passed: number; total: number }>({ passed: 0, total: 3 });

  useEffect(() => {
    elapsedRef.current = elapsedSeconds;
  }, [elapsedSeconds]);

  useEffect(() => {
    if (!started) return;
    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [started]);

  useEffect(() => {
    return () => {
      if (editDebounceRef.current) {
        clearTimeout(editDebounceRef.current);
      }
    };
  }, []);

  const pushMilestone = useCallback(
    (
      eventType: TelemetryMilestone['eventType'],
      summary: string,
      passed = lastTestCountsRef.current.passed,
      total = lastTestCountsRef.current.total,
      timestampOverride?: number
    ) => {
      const timestampSec =
        typeof timestampOverride === 'number' ? timestampOverride : elapsedRef.current;
      setMilestones((prev) => {
        if (prev.length >= 48) {
          return prev;
        }
        return [
          ...prev,
          {
            timestampSec,
            eventType,
            testsPassed: passed,
            totalTests: total,
            summary: summary.slice(0, 160),
          },
        ];
      });
    },
    []
  );

  const ensureStarted = useCallback(() => {
    if (!startedRef.current) {
      startedRef.current = true;
      setStarted(true);
      pushMilestone('start', 'Debugging session started', 0, lastTestCountsRef.current.total, 0);
    }
  }, [pushMilestone]);

  const recordEdit = useCallback(() => {
    ensureStarted();
    if (editDebounceRef.current) {
      clearTimeout(editDebounceRef.current);
    }
    editDebounceRef.current = setTimeout(() => {
      setEditCount((prev) => prev + 1);
      if (elapsedRef.current - lastEditSnapshotRef.current >= 15) {
        lastEditSnapshotRef.current = elapsedRef.current;
        pushMilestone('edit', 'Periodic editing snapshot recorded');
      }
    }, 300);
  }, [ensureStarted, pushMilestone]);

  const recordPaste = useCallback(
    (charCount: number) => {
      ensureStarted();
      setPasteEvents((prev) => prev + 1);
      setPastedChars((prev) => prev + charCount);
      pushMilestone('paste', `Pasted ${charCount} character${charCount === 1 ? '' : 's'}`);
    },
    [ensureStarted, pushMilestone]
  );

  const recordTestRun = useCallback(
    (passed: number, total: number) => {
      ensureStarted();
      lastTestCountsRef.current = { passed, total };
      setTestRuns((prev) => prev + 1);
      pushMilestone('test_run', `Executed browser tests — Self-run (unverified) (${passed}/${total} passing)`, passed, total);
    },
    [ensureStarted, pushMilestone]
  );

  const recordSubmit = useCallback(
    (passed: number, total: number, extraTestRun = false): TelemetryMilestone[] => {
      const submitMilestone: TelemetryMilestone = {
        timestampSec: elapsedRef.current,
        eventType: 'submit',
        testsPassed: passed,
        totalTests: total,
        summary: `Sealed submission for server signing (${passed}/${total} passing)`,
      };
      const nextBase = extraTestRun
        ? [
            ...milestones,
            {
              timestampSec: elapsedRef.current,
              eventType: 'test_run' as const,
              testsPassed: passed,
              totalTests: total,
              summary: `Auto-ran unit tests on submit (${passed}/${total} passing)`,
            },
          ]
        : milestones;
      const updated = nextBase.length < 50 ? [...nextBase, submitMilestone] : nextBase.slice(0, 50);
      setMilestones(updated);
      return updated;
    },
    [milestones]
  );

  const reset = useCallback((totalTests = 3) => {
    if (editDebounceRef.current) {
      clearTimeout(editDebounceRef.current);
    }
    startedRef.current = false;
    setStarted(false);
    setElapsedSeconds(0);
    elapsedRef.current = 0;
    setEditCount(0);
    setPasteEvents(0);
    setPastedChars(0);
    setTestRuns(0);
    setMilestones([]);
    lastEditSnapshotRef.current = -20;
    lastTestCountsRef.current = { passed: 0, total: totalTests };
  }, []);

  const getTelemetrySnapshot = useCallback(
    (overrideMilestones?: TelemetryMilestone[], overrideTestRuns?: number): ProcessTelemetry => ({
      editCount,
      pasteEvents,
      testRuns: typeof overrideTestRuns === 'number' ? overrideTestRuns : testRuns,
      elapsedSeconds,
      milestones: overrideMilestones ?? milestones,
    }),
    [editCount, pasteEvents, testRuns, elapsedSeconds, milestones]
  );

  return {
    elapsedSeconds,
    editCount,
    pasteEvents,
    pastedChars,
    testRuns,
    milestones,
    recordEdit,
    recordPaste,
    recordTestRun,
    recordSubmit,
    reset,
    getTelemetrySnapshot,
  };
}
