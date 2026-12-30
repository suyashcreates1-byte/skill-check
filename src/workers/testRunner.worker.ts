/// <reference lib="webworker" />

interface TestCaseInput {
  name: string;
  description?: string;
  assertionCode: string;
}

interface WorkerRequest {
  challengeId: string;
  code: string;
  testCases: TestCaseInput[];
}

interface SandboxTestResult {
  name: string;
  description?: string;
  passed: boolean;
  expected: string;
  actual: string;
  error?: string;
}

interface WorkerResponse {
  results: SandboxTestResult[];
  passedCount: number;
  totalCount: number;
  executionMs: number;
  runtimeError?: string;
  selfRunUnverified: true;
}

function stripExports(src: string): string {
  return src
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, '');
}

function formatValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return 'NaN';
    if (!Number.isFinite(val)) return val > 0 ? 'Infinity' : '-Infinity';
    return String(val);
  }
  try {
    return typeof val === 'string' ? val : JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) =>
    deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
  );
}

const assertHelper = {
  ok: (value: unknown, msg?: string) => {
    if (!value) throw new Error(msg || `Expected truthy value, received ${formatValue(value)}`);
  },
  equal: (actual: unknown, expected: unknown, msg?: string) => {
    if (actual != expected) {
      throw new Error(msg || `Expected ${formatValue(expected)}, received ${formatValue(actual)}`);
    }
  },
  strictEqual: (actual: unknown, expected: unknown, msg?: string) => {
    if (!Object.is(actual, expected)) {
      throw new Error(msg || `Expected ${formatValue(expected)}, received ${formatValue(actual)}`);
    }
  },
  deepEqual: (actual: unknown, expected: unknown, msg?: string) => {
    if (!deepEqual(actual, expected)) {
      throw new Error(msg || `Expected ${formatValue(expected)}, received ${formatValue(actual)}`);
    }
  },
  throws: (fn: () => unknown, msg?: string) => {
    let threw = false;
    try {
      fn();
    } catch {
      threw = true;
    }
    if (!threw) throw new Error(msg || 'Expected function to throw.');
  },
  doesNotReject: async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
    } catch (err) {
      throw new Error(
        msg || `Promise unexpectedly rejected: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  },
};

function delay(ms: number, value: unknown): Promise<unknown> {
  const clampedMs = Math.max(0, Math.min(500, Number(ms) || 0));
  return new Promise((resolve) => setTimeout(() => resolve(value), clampedMs));
}

// Shadow network/worker globals inside evaluated user code scope as defense-in-depth.
// The host also terminates this Web Worker after a hard 3-second timeout.
const SHADOW_HEADER = `
  const fetch = undefined;
  const XMLHttpRequest = undefined;
  const WebSocket = undefined;
  const EventSource = undefined;
  const importScripts = undefined;
  const postMessage = undefined;
  const self = undefined;
  const globalThis = undefined;
  const caches = undefined;
  const indexedDB = undefined;
  const navigator = undefined;
  const console = { log: () => {}, warn: () => {}, error: () => {} };
`;

async function runInWorker(req: WorkerRequest): Promise<WorkerResponse> {
  const startedAt = performance.now();
  const cleanedCode = stripExports(req.code);
  const testCases = Array.isArray(req.testCases) ? req.testCases.slice(0, 10) : [];

  try {
    if (req.challengeId === 'curriculum-tech-ml') {
      const fn = new Function(
        '__fmt',
        `${SHADOW_HEADER}
        ${cleanedCode}
        if (typeof cosineSimilarity !== 'function') {
          throw new Error('Expected function cosineSimilarity(vecA, vecB) to be defined.');
        }
        const results = [];

        try {
          const same = cosineSimilarity([3, 4], [3, 4]);
          const ortho = cosineSimilarity([1, 0], [0, 1]);
          const passed =
            typeof same === 'number' &&
            Number.isFinite(same) &&
            Math.abs(same - 1) < 1e-6 &&
            typeof ortho === 'number' &&
            Math.abs(ortho) < 1e-6;
          results.push({
            name: 'Computes accurate similarity for identical and orthogonal vectors',
            passed,
            expected: '',
            actual: 'same=' + __fmt(same) + ', ortho=' + __fmt(ortho),
          });
        } catch (err) {
          results.push({
            name: 'Computes accurate similarity for identical and orthogonal vectors',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          const zero = cosineSimilarity([0, 0, 0], [1, 2, 3]);
          const passed = zero === 0;
          results.push({
            name: 'Handles zero-magnitude vector without NaN',
            passed,
            expected: '',
            actual: __fmt(zero),
          });
        } catch (err) {
          results.push({
            name: 'Handles zero-magnitude vector without NaN',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          let threwMismatch = false;
          try {
            cosineSimilarity([1, 2], [1, 2, 3]);
          } catch {
            threwMismatch = true;
          }
          let threwEmpty = false;
          try {
            cosineSimilarity([], []);
          } catch {
            threwEmpty = true;
          }
          const passed = threwMismatch && threwEmpty;
          results.push({
            name: 'Throws explicit error on mismatched dimensions or empty vectors',
            passed,
            expected: '',
            actual: 'mismatchThrew=' + threwMismatch + ', emptyThrew=' + threwEmpty,
          });
        } catch (err) {
          results.push({
            name: 'Throws explicit error on mismatched dimensions or empty vectors',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        return results;`
      );
      const results = fn(formatValue) as SandboxTestResult[];
      return {
        results,
        passedCount: results.filter((r) => r.passed).length,
        totalCount: results.length,
        executionMs: Math.round(performance.now() - startedAt),
        selfRunUnverified: true,
      };
    }

    if (req.challengeId === 'curriculum-bio-seq') {
      const fn = new Function(
        '__fmt',
        `${SHADOW_HEADER}
        ${cleanedCode}
        if (typeof analyzeSequences !== 'function') {
          throw new Error('Expected function analyzeSequences(records, minGcRatio) to be defined.');
        }
        const dataset = [
          { id: 'r1', sequence: 'atgcnnGTAC', quality: 32 },
          { id: 'r2', sequence: 'ggccggtaaa', quality: 30 },
          { id: 'r3', sequence: 'atatatatat', quality: 35 },
          { id: 'r4', sequence: 'ggggcccc', quality: 18 },
        ];
        const results = [];

        try {
          const out = analyzeSequences(dataset, 0.4);
          const r1 = Array.isArray(out) ? out.find((x) => x.id === 'r1') : null;
          const passed = Boolean(r1 && Math.abs(r1.gcContent - 0.5) < 0.01);
          results.push({
            name: 'Normalizes case and excludes ambiguous N bases from GC ratio',
            passed,
            expected: '',
            actual: r1 ? __fmt(r1.gcContent) : 'r1 missing from output',
          });
        } catch (err) {
          results.push({
            name: 'Normalizes case and excludes ambiguous N bases from GC ratio',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          const out = analyzeSequences(dataset, 0.4);
          const ids = Array.isArray(out) ? out.map((x) => x.id).sort() : [];
          const passed = ids.length === 2 && ids[0] === 'r1' && ids[1] === 'r2';
          results.push({
            name: 'Filters out low-quality (<25) and low-GC reads',
            passed,
            expected: '',
            actual: __fmt(ids),
          });
        } catch (err) {
          results.push({
            name: 'Filters out low-quality (<25) and low-GC reads',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          const out = analyzeSequences(dataset, 0.4);
          const passed =
            Array.isArray(out) &&
            out.length === 2 &&
            out[0].id === 'r2' &&
            out[0].gcContent === 0.6 &&
            out[0].hasStopCodon === true;
          results.push({
            name: 'Sorts passing reads by GC content descending and detects stop codons',
            passed,
            expected: '',
            actual: Array.isArray(out) && out[0] ? __fmt(out[0]) : 'invalid output',
          });
        } catch (err) {
          results.push({
            name: 'Sorts passing reads by GC content descending and detects stop codons',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        return results;`
      );
      const results = fn(formatValue) as SandboxTestResult[];
      return {
        results,
        passedCount: results.filter((r) => r.passed).length,
        totalCount: results.length,
        executionMs: Math.round(performance.now() - startedAt),
        selfRunUnverified: true,
      };
    }

    if (req.challengeId === 'challenge-campus-queue') {
      const fn = new Function(
        '__delay',
        '__fmt',
        `return (async () => {
          ${SHADOW_HEADER}
          ${cleanedCode}
          if (typeof createQueueFetcher !== 'function') {
            throw new Error('Expected function createQueueFetcher(fetchDesk) to be defined.');
          }
          const results = [];

          try {
            const updates = [];
            const fetcher = createQueueFetcher((deskId) => {
              if (deskId === 'desk-a') return __delay(45, { waitingCount: 9 });
              return __delay(10, { waitingCount: 2 });
            });
            const p1 = fetcher.selectDesk('desk-a', (u) => updates.push(u));
            const p2 = fetcher.selectDesk('desk-b', (u) => updates.push(u));
            await Promise.all([p1, p2]);
            const last = updates[updates.length - 1];
            const passed = Boolean(last && last.deskId === 'desk-b' && last.waitingCount === 2);
            results.push({
              name: 'Ignores stale out-of-order response',
              passed,
              expected: '',
              actual: last ? __fmt(last) : 'no update emitted',
            });
          } catch (err) {
            results.push({
              name: 'Ignores stale out-of-order response',
              passed: false,
              expected: '',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          try {
            const updates = [];
            const fetcher = createQueueFetcher((deskId) => {
              if (deskId === 'desk-a') return __delay(5, { waitingCount: 5 });
              return __delay(5, { waitingCount: 3 });
            });
            await fetcher.selectDesk('desk-a', (u) => updates.push(u));
            await fetcher.selectDesk('desk-b', (u) => updates.push(u));
            const passed =
              updates.length === 2 &&
              updates[0].deskId === 'desk-a' &&
              updates[0].waitingCount === 5 &&
              updates[1].deskId === 'desk-b' &&
              updates[1].waitingCount === 3;
            results.push({
              name: 'Updates normally for sequential switches',
              passed,
              expected: '',
              actual: updates.length + ' update(s): ' + __fmt(updates),
            });
          } catch (err) {
            results.push({
              name: 'Updates normally for sequential switches',
              passed: false,
              expected: '',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          try {
            const updates = [];
            const fetcher = createQueueFetcher((deskId) => {
              if (deskId === 'desk-a') return __delay(35, { waitingCount: 11 });
              return __delay(5, { waitingCount: 4 });
            });
            const p1 = fetcher.selectDesk('desk-a', (u) => updates.push(u));
            const p2 = fetcher.selectDesk('desk-b', (u) => updates.push(u));
            await Promise.all([p1, p2]);
            const passed = updates.length === 1 && updates[0].deskId === 'desk-b';
            results.push({
              name: 'Superseded request resolves silently',
              passed,
              expected: '',
              actual: updates.length + ' update(s): ' + __fmt(updates),
            });
          } catch (err) {
            results.push({
              name: 'Superseded request resolves silently',
              passed: false,
              expected: '',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          return results;
        })();`
      );
      const results = (await fn(delay, formatValue)) as SandboxTestResult[];
      return {
        results,
        passedCount: results.filter((r) => r.passed).length,
        totalCount: results.length,
        executionMs: Math.round(performance.now() - startedAt),
        selfRunUnverified: true,
      };
    }

    if (req.challengeId === 'challenge-team-balancer') {
      const fn = new Function(
        '__fmt',
        `${SHADOW_HEADER}
        ${cleanedCode}
        if (typeof assignToTeams !== 'function') {
          throw new Error('Expected function assignToTeams(participants, teamCount) to be defined.');
        }
        const sample = [
          { id: 's1', name: 'Ava', skill: 9 },
          { id: 's2', name: 'Ben', skill: 8 },
          { id: 's3', name: 'Chen', skill: 6 },
          { id: 's4', name: 'Dia', skill: 5 },
          { id: 's5', name: 'Eli', skill: 2 },
          { id: 's6', name: 'Fay', skill: 2 },
        ];
        const results = [];

        try {
          const teams = assignToTeams(sample, 2);
          const sums = Array.isArray(teams)
            ? teams.map((t) => t.reduce((acc, p) => acc + (p.skill || 0), 0))
            : [];
          const delta = sums.length === 2 ? Math.abs(sums[0] - sums[1]) : 999;
          results.push({
            name: 'Balances total skill score across teams',
            passed: delta <= 1,
            expected: '',
            actual: 'sums=' + __fmt(sums) + ' (delta ' + delta + ')',
          });
        } catch (err) {
          results.push({
            name: 'Balances total skill score across teams',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          const withDup = [...sample, sample[0]];
          const teams = assignToTeams(withDup, 2);
          const flatIds = Array.isArray(teams) ? teams.flat().map((p) => p.id) : [];
          const uniqueCount = new Set(flatIds).size;
          const passed = flatIds.length === sample.length && uniqueCount === sample.length;
          results.push({
            name: 'Preserves unique participant assignment',
            passed,
            expected: '',
            actual: flatIds.length + ' assigned, ' + uniqueCount + ' unique',
          });
        } catch (err) {
          results.push({
            name: 'Preserves unique participant assignment',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          const teams = assignToTeams([], 3);
          const passed =
            Array.isArray(teams) &&
            teams.length === 3 &&
            teams.every((t) => Array.isArray(t) && t.length === 0);
          results.push({
            name: 'Handles empty or single-team input',
            passed,
            expected: '',
            actual: __fmt(teams),
          });
        } catch (err) {
          results.push({
            name: 'Handles empty or single-team input',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        return results;`
      );
      const results = fn(formatValue) as SandboxTestResult[];
      return {
        results,
        passedCount: results.filter((r) => r.passed).length,
        totalCount: results.length,
        executionMs: Math.round(performance.now() - startedAt),
        selfRunUnverified: true,
      };
    }

    if (req.challengeId === 'challenge-privacy-exporter') {
      const fn = new Function(
        '__fmt',
        `${SHADOW_HEADER}
        ${cleanedCode}
        if (typeof exportAnonymousSurvey !== 'function') {
          throw new Error('Expected function exportAnonymousSurvey(rows) to be defined.');
        }
        const rows = [
          {
            email: 'maya@campus.edu',
            uid: 'u-9042',
            courseCode: 'CS-201',
            rating: 5,
            comment: "=cmd|' /C calc'!A0",
          },
          {
            email: 'leo@campus.edu',
            uid: 'u-1180',
            courseCode: 'CS-201',
            rating: 4,
            comment: '+SUM(A1:A2)',
          },
        ];
        const results = [];

        try {
          const out = exportAnonymousSurvey(rows);
          const first = out && out[0] ? out[0] : {};
          const forbidden = ['studentEmail', 'email', 'internalId', 'uid'];
          const leaked = forbidden.filter((k) => k in first);
          results.push({
            name: 'Removes studentEmail and internalId fields',
            passed: Array.isArray(out) && out.length === 2 && leaked.length === 0,
            expected: '',
            actual:
              leaked.length === 0
                ? 'clean keys: ' + __fmt(Object.keys(first))
                : 'leaked keys: ' + __fmt(leaked),
          });
        } catch (err) {
          results.push({
            name: 'Removes studentEmail and internalId fields',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          const out = exportAnonymousSurvey(rows);
          const c0 = String(out?.[0]?.comment ?? '');
          const c1 = String(out?.[1]?.comment ?? '');
          const unsafe0 = /^[=+\\-@]/.test(c0);
          const unsafe1 = /^[=+\\-@]/.test(c1);
          results.push({
            name: 'Sanitizes CSV formula prefixes',
            passed: !unsafe0 && !unsafe1 && c0.length > 0 && c1.length > 0,
            expected: '',
            actual: __fmt([c0, c1]),
          });
        } catch (err) {
          results.push({
            name: 'Sanitizes CSV formula prefixes',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        try {
          const out = exportAnonymousSurvey(rows);
          const first = out?.[0] || {};
          const passed = first.course === 'CS-201' && first.rating === 5;
          results.push({
            name: 'Retains valid ratings and course codes',
            passed,
            expected: '',
            actual: __fmt({ course: first.course, rating: first.rating }),
          });
        } catch (err) {
          results.push({
            name: 'Retains valid ratings and course codes',
            passed: false,
            expected: '',
            actual: 'threw error',
            error: err && err.message ? err.message : String(err),
          });
        }

        return results;`
      );
      const results = fn(formatValue) as SandboxTestResult[];
      return {
        results,
        passedCount: results.filter((r) => r.passed).length,
        totalCount: results.length,
        executionMs: Math.round(performance.now() - startedAt),
        selfRunUnverified: true,
      };
    }

    if (testCases.length === 0) {
      return {
        results: [],
        passedCount: 0,
        totalCount: 0,
        executionMs: Math.round(performance.now() - startedAt),
        runtimeError: 'No runnable test cases were provided for this challenge.',
        selfRunUnverified: true,
      };
    }

    const casesJson = JSON.stringify(
      testCases.map((tc) => ({
        name: String(tc.name || 'Custom Assertion').slice(0, 120),
        assertionCode: String(tc.assertionCode || '').trim().slice(0, 2000),
      }))
    );

    const fn = new Function(
      'assert',
      '__delay',
      '__fmt',
      '__cases',
      `return (async () => {
        ${SHADOW_HEADER}
        ${cleanedCode}
        const results = [];
        for (const tc of __cases) {
          if (!tc.assertionCode) {
            results.push({
              name: tc.name,
              passed: false,
              expected: '',
              actual: 'empty assertionCode',
              error: 'Assertion code is empty.',
            });
            continue;
          }
          try {
            await eval('(async () => {' + tc.assertionCode + '})()');
            results.push({
              name: tc.name,
              passed: true,
              expected: '',
              actual: 'Assertion passed',
            });
          } catch (err) {
            results.push({
              name: tc.name,
              passed: false,
              expected: '',
              actual: 'Assertion failed',
              error: err && err.message ? err.message : String(err),
            });
          }
        }
        return results;
      })();`
    );

    const results = (await fn(assertHelper, delay, formatValue, JSON.parse(casesJson))) as SandboxTestResult[];
    return {
      results,
      passedCount: results.filter((r) => r.passed).length,
      totalCount: results.length,
      executionMs: Math.round(performance.now() - startedAt),
      selfRunUnverified: true,
    };
  } catch (err) {
    return {
      results: [],
      passedCount: 0,
      totalCount: Math.max(testCases.length, 1),
      executionMs: Math.round(performance.now() - startedAt),
      runtimeError: err instanceof Error ? err.message : String(err),
      selfRunUnverified: true,
    };
  }
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const payload = event.data;
  if (!payload || typeof payload.code !== 'string') {
    self.postMessage({
      results: [],
      passedCount: 0,
      totalCount: 1,
      executionMs: 0,
      runtimeError: 'Invalid test runner payload.',
      selfRunUnverified: true,
    } satisfies WorkerResponse);
    return;
  }

  void runInWorker(payload).then((result) => {
    self.postMessage(result);
  });
});
