import type { Challenge, CommunityOpportunity, SkillReceipt } from '../types/skillcheck';

export const DEMO_RECEIPT_ID = 'SC-2026-8419';

export const SEED_CHALLENGES: Challenge[] = [
  {
    id: 'challenge-campus-queue',
    slug: 'campus-queue-race-condition',
    title: 'Fix Race Condition in Campus Queue Hook',
    domain: 'Frontend Debugging',
    difficulty: 'Intermediate',
    estimatedMinutes: 2,
    brokenDescription:
      'Students switching between office-hour desks see stale queue counts because earlier fetch responses resolve after newer requests. Cancel or guard out-of-order responses so only the latest desk request updates state.',
    starterCode: `export function createQueueFetcher(fetchDesk) {
  let latestCount = 0;

  async function selectDesk(deskId, onUpdate) {
    const response = await fetchDesk(deskId);
    // BUG: slow response for desk-a overwrites newer desk-b state
    latestCount = response.waitingCount;
    onUpdate({ deskId, waitingCount: latestCount });
  }

  return { selectDesk };
}`,
    testCases: [
      {
        name: 'Ignores stale out-of-order response',
        description: 'When desk-a resolves after desk-b, state must retain desk-b count.',
        assertionCode: 'assert.deepEqual(updates.at(-1), { deskId: "desk-b", waitingCount: 2 });',
      },
      {
        name: 'Updates normally for sequential switches',
        description: 'Sequential desk selections propagate their exact waiting counts.',
        assertionCode: 'assert.equal(updates.length, 2);',
      },
      {
        name: 'Does not throw on cancelled request',
        description: 'Superseded requests resolve silently without crashing state subscribers.',
        assertionCode: 'assert.doesNotReject(() => firstPromise);',
      },
    ],
  },
  {
    id: 'challenge-team-balancer',
    slug: 'fair-team-balancer-scoring',
    title: 'Repair Fair Team-Balancer Scoring Bug',
    domain: 'Algorithmic Logic',
    difficulty: 'Intermediate',
    estimatedMinutes: 2,
    brokenDescription:
      'A campus hackathon mixer assigns duplicate students to the same team and ignores skill variance when picking the weakest group. Fix the tie-breaking and membership check so every team receives balanced, unique participants.',
    starterCode: `export function assignToTeams(participants, teamCount) {
  const teams = Array.from({ length: teamCount }, () => []);

  for (const person of participants) {
    // BUG: picks index 0 whenever sums tie and uses lexicographical sort
    const target = teams.sort((a, b) => a.length - b.length)[0];
    target.push(person);
  }

  return teams;
}`,
    testCases: [
      {
        name: 'Balances total skill score across teams',
        description: 'Team totals stay within a delta of 1 skill point for even inputs.',
        assertionCode: 'assert.ok(maxSum - minSum <= 1);',
      },
      {
        name: 'Preserves unique participant assignment',
        description: 'No student appears in more than one team or is dropped.',
        assertionCode: 'assert.equal(new Set(flattenedIds).size, participants.length);',
      },
      {
        name: 'Handles empty or single-team input',
        description: 'Returns valid empty team arrays without NaN or undefined slots.',
        assertionCode: 'assert.equal(assignToTeams([], 3).length, 3);',
      },
    ],
  },
  {
    id: 'challenge-privacy-exporter',
    slug: 'privacy-leak-survey-exporter',
    title: 'Patch Privacy Leak in Student Survey Exporter',
    domain: 'Security & Data Ethics',
    difficulty: 'Foundational',
    estimatedMinutes: 2,
    brokenDescription:
      'The CSV summary helper accidentally leaks raw student email addresses and internal IDs when exporting anonymous course feedback. Strip personally identifiable fields and block formula-injection prefixes.',
    starterCode: `export function exportAnonymousSurvey(rows) {
  return rows.map((row) => ({
    studentEmail: row.email, // BUG: exports raw PII
    internalId: row.uid,
    course: row.courseCode,
    rating: row.rating,
    comment: row.comment,
  }));
}`,
    testCases: [
      {
        name: 'Removes studentEmail and internalId fields',
        description: 'Exported records must contain only non-identifying course feedback fields.',
        assertionCode: 'assert.equal("studentEmail" in exported[0], false);',
      },
      {
        name: 'Sanitizes CSV formula prefixes',
        description: 'Comments starting with =, +, -, or @ are prefixed safely.',
        assertionCode: 'assert.equal(exported[0].comment.startsWith("=cmd"), false);',
      },
      {
        name: 'Retains valid ratings and course codes',
        description: 'Course identifier and numeric rating remain accurate for club analytics.',
        assertionCode: 'assert.equal(exported[0].rating, 5);',
      },
    ],
  },
];

export const SEED_DEMO_RECEIPT: SkillReceipt = {
  id: DEMO_RECEIPT_ID,
  serialNumber: DEMO_RECEIPT_ID,
  uid: 'demo-seed-aarav',
  studentName: 'Aarav Sharma',
  challengeId: 'challenge-campus-queue',
  challengeTitle: 'Fix Race Condition in Campus Queue Hook',
  domain: 'Frontend Debugging',
  score: 94,
  scoreBreakdown: {
    correctness: 48,
    processIntegrity: 23,
    reasoning: 23,
  },
  attestationMode: 'LOCAL_CRYPTO_SANDBOX',
  enclaveProvider:
    'SkillCheck ECDSA P-256 Sandbox Signer (Live Intel TDX activates via TEE_API_KEY)',
  codeHashSha256: '4f9c2d1e8b7a6053c4e291f0a8d7b6c5e4f3a29182736455a1b2c3d4e5f60718',
  telemetryHashSha256: '8a1b7c3d5e9f02468ace13579bdf24680123456789abcdeffedcba9876543210',
  explanationHashSha256: 'c2e4a680f1d3b5972468ace013579bdf112233445566778899aabbccddeeff00',
  attestationQuote:
    'SANDBOX-ECDSA-P256-QUOTE:pending_server_signature_hydration',
  signatureHex:
    '00'.repeat(64),
  publicKeyPem: `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE8qN9f3Lw2T1R7V5K4M2B8D6X0Z9C
5H7J3P1Q8S4U6W2Y0A9E3G5I7K1M3O5Q==
-----END PUBLIC KEY-----`,
  issuedAt: '2026-10-14T18:42:00Z',
  pasteEvents: 0,
  processMilestones: [
    {
      timestampSec: 0,
      eventType: 'start',
      testsPassed: 0,
      totalTests: 3,
      summary: 'Opened campus queue race condition lab',
    },
    {
      timestampSec: 18,
      eventType: 'test_run',
      testsPassed: 1,
      totalTests: 3,
      summary: 'Reproduced stale out-of-order desk response (1/3 passing)',
    },
    {
      timestampSec: 44,
      eventType: 'edit',
      testsPassed: 1,
      totalTests: 3,
      summary: 'Added monotonic activeRequestId guard before state update',
    },
    {
      timestampSec: 63,
      eventType: 'test_run',
      testsPassed: 3,
      totalTests: 3,
      summary: 'Verified all async race condition assertions (3/3 passing)',
    },
    {
      timestampSec: 79,
      eventType: 'submit',
      testsPassed: 3,
      totalTests: 3,
      summary: 'Sealed source hash, trace hash, and explanation for signing',
    },
  ],
};

export const SEED_OPPORTUNITIES: CommunityOpportunity[] = [
  {
    id: 'opp-hackathon-slot',
    title: 'Frontend Lead — CivicTransit Hackathon Team',
    orgName: 'Northside Student Builders',
    type: 'Hackathon Team',
    requiredDomain: 'Frontend Debugging',
    minScore: 80,
    estimatedStipendOrRoi: '$1,500 prize pool share',
    locationType: 'In-Person · 48h Sprint',
    description:
      'Join a 4-student civic transit team shipping an accessible bus arrival board with live route updates and low-bandwidth fallbacks.',
  },
  {
    id: 'opp-engineering-club',
    title: 'Core Maintainer — Open Campus Systems Club',
    orgName: 'University Engineering Society',
    type: 'Campus Engineering Club',
    requiredDomain: 'Algorithmic Logic',
    minScore: 75,
    estimatedStipendOrRoi: 'Club fellowship & compute credits',
    locationType: 'Hybrid · Weekly Lab',
    description:
      'Maintain scheduling utilities and team-formation tools used by 1,200+ undergraduate club members each semester.',
  },
  {
    id: 'opp-peer-tutor',
    title: 'Verified Peer Tutor — Data Structures & Debugging',
    orgName: 'CS Learning Commons',
    type: 'Verified Peer Tutor',
    requiredDomain: 'Algorithmic Logic',
    minScore: 85,
    estimatedStipendOrRoi: '$22/hr · 6 hrs/week',
    locationType: 'Campus Library · Drop-In',
    description:
      'Lead structured 20-minute debugging walkthroughs for introductory CS cohorts without sharing solution keys.',
  },
  {
    id: 'opp-tech-clinic',
    title: 'Privacy Auditor — Local Community Tech Clinic',
    orgName: 'Civic Digital Aid Initiative',
    type: 'Community Tech Clinic',
    requiredDomain: 'Security & Data Ethics',
    minScore: 72,
    estimatedStipendOrRoi: '24 service hours + reference letter',
    locationType: 'Local Library · Saturdays',
    description:
      'Help neighborhood nonprofits anonymize intake spreadsheets and verify safe survey export defaults before publishing reports.',
  },
  {
    id: 'opp-lab-assistant',
    title: 'Undergraduate Systems Lab Assistant',
    orgName: 'Distributed Systems Research Lab',
    type: 'Paid Campus Lab Assistant',
    requiredDomain: 'Frontend Debugging',
    minScore: 88,
    estimatedStipendOrRoi: '$26/hr · 10 hrs/week',
    locationType: 'On-Campus · Engineering Hall',
    description:
      'Build verification dashboards and telemetry viewers for confidential-computing coursework with zero raw student code retention.',
  },
];
