import type { ChallengeTestSummary } from '../types/skillcheck';

export const REFERENCE_FIXES: Record<
  string,
  { code: string; explanation: string }
> = {
  'challenge-campus-queue': {
    code: `export function createQueueFetcher(fetchDesk) {
  let activeRequestId = 0;
  let latestCount = 0;

  async function selectDesk(deskId, onUpdate) {
    const requestId = ++activeRequestId;
    const response = await fetchDesk(deskId);
    if (requestId !== activeRequestId) {
      return;
    }
    latestCount = response.waitingCount;
    onUpdate({ deskId, waitingCount: latestCount });
  }

  return { selectDesk };
}`,
    explanation:
      'The race condition happened because every async fetchDesk call unconditionally called onUpdate when it resolved, letting a slower request for desk-a overwrite a newer selection for desk-b. By incrementing a monotonic activeRequestId per call and discarding any response whose requestId no longer matches, only the latest desk selection updates UI state.',
  },
  'challenge-team-balancer': {
    code: `export function assignToTeams(participants, teamCount) {
  if (!Number.isInteger(teamCount) || teamCount <= 0) return [];
  const teams = Array.from({ length: teamCount }, () => []);
  const teamTotals = Array.from({ length: teamCount }, () => 0);
  const seen = new Set();

  const sorted = [...participants].sort((a, b) => (b.skill || 0) - (a.skill || 0));

  for (const person of sorted) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);

    let bestIndex = 0;
    for (let i = 1; i < teamCount; i++) {
      const lowerScore = teamTotals[i] < teamTotals[bestIndex];
      const tiedAndSmaller =
        teamTotals[i] === teamTotals[bestIndex] &&
        teams[i].length < teams[bestIndex].length;
      if (lowerScore || tiedAndSmaller) {
        bestIndex = i;
      }
    }

    teams[bestIndex].push(person);
    teamTotals[bestIndex] += person.skill || 0;
  }

  return teams;
}`,
    explanation:
      'The original allocator ignored participant skill scores and mutated the teams array while sorting only by length, causing uneven team totals. Sorting participants by descending skill, tracking seen IDs for uniqueness, and assigning each student to the team with the lowest cumulative score keeps teams balanced and duplicate-free.',
  },
  'challenge-privacy-exporter': {
    code: `function sanitizeCell(value) {
  const str = String(value ?? '');
  return /^[=+\\-@]/.test(str) ? "'" + str : str;
}

export function exportAnonymousSurvey(rows) {
  return rows.map((row) => ({
    course: sanitizeCell(row.courseCode),
    rating: Number(row.rating),
    comment: sanitizeCell(row.comment),
  }));
}`,
    explanation:
      'The exporter previously copied raw student email addresses and internal UIDs directly into CSV-ready records and left leading formula characters unescaped. Projecting only non-identifying fields (course, rating, comment) removes PII leakage, and prefixing cells that begin with =, +, -, or @ prevents spreadsheet formula injection.',
  },
};

const WORKER_HARNESS = `
self.onmessage = async function (event) {
  const { challengeId, userCode } = event.data;

  function stripExports(src) {
    return src
      .replace(/^\\s*export\\s+default\\s+/gm, '')
      .replace(/^\\s*export\\s+(?=(?:async\\s+)?function|const|let|var|class)/gm, '');
  }

  const cleaned = stripExports(userCode || '');

  function fmt(val) {
    try {
      return typeof val === 'string' ? val : JSON.stringify(val);
    } catch (_e) {
      return String(val);
    }
  }

  function delay(ms, value) {
    return new Promise((resolve) => setTimeout(() => resolve(value), ms));
  }

  const results = [];

  try {
    if (challengeId === 'challenge-campus-queue') {
      const factory = new Function(cleaned + '\\nreturn typeof createQueueFetcher === "function" ? createQueueFetcher : null;');
      const createQueueFetcher = factory();
      if (typeof createQueueFetcher !== 'function') {
        throw new Error('Expected function createQueueFetcher(fetchDesk) to be defined.');
      }

      // Test 1: Out-of-order race condition
      try {
        const updates = [];
        const fetcher = createQueueFetcher((deskId) => {
          if (deskId === 'desk-a') return delay(45, { waitingCount: 9 });
          return delay(10, { waitingCount: 2 });
        });
        const p1 = fetcher.selectDesk('desk-a', (u) => updates.push(u));
        const p2 = fetcher.selectDesk('desk-b', (u) => updates.push(u));
        await Promise.all([p1, p2]);
        const last = updates[updates.length - 1];
        const passed = last && last.deskId === 'desk-b' && last.waitingCount === 2;
        results.push({
          name: 'Ignores stale out-of-order response',
          description: 'When desk-a resolves after desk-b, state must retain desk-b count (2).',
          passed: Boolean(passed),
          expected: '{ deskId: "desk-b", waitingCount: 2 }',
          actual: last ? fmt(last) : 'no update emitted',
        });
      } catch (err) {
        results.push({
          name: 'Ignores stale out-of-order response',
          description: 'When desk-a resolves after desk-b, state must retain desk-b count (2).',
          passed: false,
          expected: '{ deskId: "desk-b", waitingCount: 2 }',
          actual: 'threw error',
          error: err.message,
        });
      }

      // Test 2: Sequential switches
      try {
        const updates = [];
        const fetcher = createQueueFetcher((deskId) => {
          if (deskId === 'desk-a') return delay(5, { waitingCount: 5 });
          return delay(5, { waitingCount: 3 });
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
          description: 'Sequential desk selections propagate their exact waiting counts.',
          passed,
          expected: '2 updates: desk-a (5), desk-b (3)',
          actual: updates.length + ' update(s): ' + fmt(updates),
        });
      } catch (err) {
        results.push({
          name: 'Updates normally for sequential switches',
          description: 'Sequential desk selections propagate their exact waiting counts.',
          passed: false,
          expected: '2 updates: desk-a (5), desk-b (3)',
          actual: 'threw error',
          error: err.message,
        });
      }

      // Test 3: Superseded request resolves silently
      try {
        const updates = [];
        const fetcher = createQueueFetcher((deskId) => {
          if (deskId === 'desk-a') return delay(35, { waitingCount: 11 });
          return delay(5, { waitingCount: 4 });
        });
        const firstPromise = fetcher.selectDesk('desk-a', (u) => updates.push(u));
        const secondPromise = fetcher.selectDesk('desk-b', (u) => updates.push(u));
        await Promise.all([firstPromise, secondPromise]);
        const passed = updates.length === 1 && updates[0].deskId === 'desk-b';
        results.push({
          name: 'Superseded request resolves silently',
          description: 'Only the active request invokes onUpdate; superseded promise resolves cleanly.',
          passed,
          expected: '1 update for desk-b, zero rejections',
          actual: updates.length + ' update(s): ' + fmt(updates),
        });
      } catch (err) {
        results.push({
          name: 'Superseded request resolves silently',
          description: 'Only the active request invokes onUpdate; superseded promise resolves cleanly.',
          passed: false,
          expected: '1 update for desk-b, zero rejections',
          actual: 'threw error',
          error: err.message,
        });
      }
    } else if (challengeId === 'challenge-team-balancer') {
      const factory = new Function(cleaned + '\\nreturn typeof assignToTeams === "function" ? assignToTeams : null;');
      const assignToTeams = factory();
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

      // Test 1: Balances total skill score across teams
      try {
        const teams = assignToTeams(sample, 2);
        const sums = Array.isArray(teams)
          ? teams.map((t) => t.reduce((acc, p) => acc + (p.skill || 0), 0))
          : [];
        const delta = sums.length === 2 ? Math.abs(sums[0] - sums[1]) : 999;
        results.push({
          name: 'Balances total skill score across teams',
          description: 'Team skill totals stay within a delta of 1 point across both groups.',
          passed: delta <= 1,
          expected: 'skill sum delta <= 1',
          actual: 'sums=' + fmt(sums) + ' (delta ' + delta + ')',
        });
      } catch (err) {
        results.push({
          name: 'Balances total skill score across teams',
          description: 'Team skill totals stay within a delta of 1 point across both groups.',
          passed: false,
          expected: 'skill sum delta <= 1',
          actual: 'threw error',
          error: err.message,
        });
      }

      // Test 2: Preserves unique participant assignment
      try {
        const withDup = [...sample, sample[0]];
        const teams = assignToTeams(withDup, 2);
        const flatIds = Array.isArray(teams) ? teams.flat().map((p) => p.id) : [];
        const uniqueCount = new Set(flatIds).size;
        const passed = flatIds.length === sample.length && uniqueCount === sample.length;
        results.push({
          name: 'Preserves unique participant assignment',
          description: 'Every participant appears exactly once even if input contains a duplicate ID.',
          passed,
          expected: '6 assigned, 6 unique IDs',
          actual: flatIds.length + ' assigned, ' + uniqueCount + ' unique',
        });
      } catch (err) {
        results.push({
          name: 'Preserves unique participant assignment',
          description: 'Every participant appears exactly once even if input contains a duplicate ID.',
          passed: false,
          expected: '6 assigned, 6 unique IDs',
          actual: 'threw error',
          error: err.message,
        });
      }

      // Test 3: Handles empty input cleanly
      try {
        const teams = assignToTeams([], 3);
        const passed =
          Array.isArray(teams) && teams.length === 3 && teams.every((t) => Array.isArray(t) && t.length === 0);
        results.push({
          name: 'Handles empty or single-team input',
          description: 'Returns 3 empty team arrays for empty participant list.',
          passed,
          expected: '[[], [], []]',
          actual: fmt(teams),
        });
      } catch (err) {
        results.push({
          name: 'Handles empty or single-team input',
          description: 'Returns 3 empty team arrays for empty participant list.',
          passed: false,
          expected: '[[], [], []]',
          actual: 'threw error',
          error: err.message,
        });
      }
    } else if (challengeId === 'challenge-privacy-exporter') {
      const factory = new Function(cleaned + '\\nreturn typeof exportAnonymousSurvey === "function" ? exportAnonymousSurvey : null;');
      const exportAnonymousSurvey = factory();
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

      // Test 1: Removes PII fields
      try {
        const out = exportAnonymousSurvey(rows);
        const first = out && out[0] ? out[0] : {};
        const forbidden = ['studentEmail', 'email', 'internalId', 'uid'];
        const leaked = forbidden.filter((k) => k in first);
        results.push({
          name: 'Removes studentEmail and internalId fields',
          description: 'Exported records must strip all identifying student fields.',
          passed: Array.isArray(out) && out.length === 2 && leaked.length === 0,
          expected: 'zero PII keys present',
          actual: leaked.length === 0 ? 'clean keys: ' + fmt(Object.keys(first)) : 'leaked keys: ' + fmt(leaked),
        });
      } catch (err) {
        results.push({
          name: 'Removes studentEmail and internalId fields',
          description: 'Exported records must strip all identifying student fields.',
          passed: false,
          expected: 'zero PII keys present',
          actual: 'threw error',
          error: err.message,
        });
      }

      // Test 2: Sanitizes CSV formula prefixes
      try {
        const out = exportAnonymousSurvey(rows);
        const c0 = String(out?.[0]?.comment ?? '');
        const c1 = String(out?.[1]?.comment ?? '');
        const unsafe0 = /^[=+\\-@]/.test(c0);
        const unsafe1 = /^[=+\\-@]/.test(c1);
        results.push({
          name: 'Sanitizes CSV formula prefixes',
          description: 'Comments starting with =, +, -, or @ must be safely neutralized.',
          passed: !unsafe0 && !unsafe1 && c0.length > 0 && c1.length > 0,
          expected: "escaped prefix (e.g. '=cmd...)",
          actual: fmt([c0, c1]),
        });
      } catch (err) {
        results.push({
          name: 'Sanitizes CSV formula prefixes',
          description: 'Comments starting with =, +, -, or @ must be safely neutralized.',
          passed: false,
          expected: "escaped prefix (e.g. '=cmd...)",
          actual: 'threw error',
          error: err.message,
        });
      }

      // Test 3: Retains valid ratings and course codes
      try {
        const out = exportAnonymousSurvey(rows);
        const first = out?.[0] || {};
        const passed = first.course === 'CS-201' && first.rating === 5;
        results.push({
          name: 'Retains valid ratings and course codes',
          description: 'Course identifier and numeric rating remain intact for department analytics.',
          passed,
          expected: '{ course: "CS-201", rating: 5 }',
          actual: fmt({ course: first.course, rating: first.rating }),
        });
      } catch (err) {
        results.push({
          name: 'Retains valid ratings and course codes',
          description: 'Course identifier and numeric rating remain intact for department analytics.',
          passed: false,
          expected: '{ course: "CS-201", rating: 5 }',
          actual: 'threw error',
          error: err.message,
        });
      }
    } else {
      throw new Error('No runnable test harness registered for challenge: ' + challengeId);
    }

    const passedCount = results.filter((r) => r.passed).length;
    self.postMessage({
      ok: true,
      summary: { passed: passedCount, total: results.length, results },
    });
  } catch (err) {
    self.postMessage({
      ok: false,
      runtimeError: err instanceof Error ? err.message : String(err),
    });
  }
};
`;

export async function runChallengeTests(
  challengeId: string,
  userCode: string
): Promise<ChallengeTestSummary> {
  return new Promise((resolve) => {
    let settled = false;
    let workerUrl = '';
    let worker: Worker | null = null;

    const finish = (summary: ChallengeTestSummary) => {
      if (settled) return;
      settled = true;
      if (worker) {
        worker.terminate();
      }
      if (workerUrl) {
        URL.revokeObjectURL(workerUrl);
      }
      resolve(summary);
    };

    try {
      const blob = new Blob([WORKER_HARNESS], { type: 'application/javascript' });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);

      const timer = setTimeout(() => {
        finish({
          passed: 0,
          total: 3,
          results: [],
          runtimeError: 'Execution timed out after 2.5s. Check for infinite loops or unresolved promises.',
        });
      }, 2500);

      worker.onmessage = (event) => {
        clearTimeout(timer);
        if (event.data?.ok && event.data?.summary) {
          finish(event.data.summary as ChallengeTestSummary);
        } else {
          finish({
            passed: 0,
            total: 3,
            results: [],
            runtimeError: event.data?.runtimeError || 'Unable to execute challenge tests.',
          });
        }
      };

      worker.onerror = (err) => {
        clearTimeout(timer);
        finish({
          passed: 0,
          total: 3,
          results: [],
          runtimeError: err.message || 'Syntax or runtime error in submitted code.',
        });
      };

      worker.postMessage({ challengeId, userCode });
    } catch (err) {
      finish({
        passed: 0,
        total: 3,
        results: [],
        runtimeError: err instanceof Error ? err.message : 'Unable to start isolated test worker.',
      });
    }
  });
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
