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
      pushMilestone('test_run', `Executed local unit tests (${passed}/${total} passing)`, passed, total);
    },
    [ensureStarted, pushMilestone]
  );

  const recordSubmit = useCallback(
    (passed: number, total: number): TelemetryMilestone[] => {
      const submitMilestone: TelemetryMilestone = {
        timestampSec: elapsedRef.current,
        eventType: 'submit',
        testsPassed: passed,
        totalTests: total,
        summary: `Sealed submission for TEE grading (${passed}/${total} passing)`,
      };
      const updated = milestones.length < 50 ? [...milestones, submitMilestone] : milestones;
      setMilestones(updated);
      return updated;
    },
    [milestones]
  );

  const loadJudgeDemoProgression = useCallback((totalTests: number) => {
    if (editDebounceRef.current) {
      clearTimeout(editDebounceRef.current);
    }
    startedRef.current = true;
    setStarted(true);
    setElapsedSeconds(42);
    elapsedRef.current = 42;
    setEditCount(11);
    setPasteEvents(0);
    setPastedChars(0);
    setTestRuns(2);
    lastEditSnapshotRef.current = 30;
    lastTestCountsRef.current = { passed: totalTests, total: totalTests };
    setMilestones([
      {
        timestampSec: 0,
        eventType: 'start',
        testsPassed: 0,
        totalTests,
        summary: 'Debugging session started (Judge Demo)',
      },
      {
        timestampSec: 12,
        eventType: 'test_run',
        testsPassed: 1,
        totalTests,
        summary: `Baseline test run before patch (1/${totalTests} passing)`,
      },
      {
        timestampSec: 27,
        eventType: 'edit',
        testsPassed: 1,
        totalTests,
        summary: 'Applied targeted fix to core logic',
      },
      {
        timestampSec: 42,
        eventType: 'test_run',
        testsPassed: totalTests,
        totalTests,
        summary: `Prefilled reference fix (${totalTests}/${totalTests} passing)`,
      },
    ]);
  }, []);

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
    (overrideMilestones?: TelemetryMilestone[]): ProcessTelemetry => ({
      editCount,
      pasteEvents,
      testRuns,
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
    loadJudgeDemoProgression,
    reset,
    getTelemetrySnapshot,
  };
}
