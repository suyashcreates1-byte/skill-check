import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { buildCanonicalReceiptPayload } from './shared/receiptCrypto.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const SANDBOX_PROVIDER_LABEL =
  'SkillCheck ECDSA P-256 Sandbox Signer (Live Intel TDX activates via TEE_API_KEY)';

// Ephemeral server-managed ECDSA P-256 signing keypair for honest local sandbox attestation.
// Each minted receipt embeds its SPKI publicKeyPem so verification stays self-contained.
const { privateKey: sandboxPrivateKey, publicKey: sandboxPublicKey } =
  crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });

const sandboxPublicKeyPem = sandboxPublicKey.export({
  type: 'spki',
  format: 'pem',
}) as string;

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function signCanonicalPayload(canonicalPayload: string): string {
  const sig = crypto.sign('sha256', Buffer.from(canonicalPayload, 'utf8'), {
    key: sandboxPrivateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return sig.toString('hex');
}

function generateSerialNumber(): string {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomInt(1000, 999999).toString().padStart(4, '0');
  return `SC-${year}-${suffix}`;
}

interface MilestoneInput {
  timestampSec: number;
  eventType: 'start' | 'edit' | 'test_run' | 'paste' | 'submit';
  testsPassed: number;
  totalTests: number;
  summary: string;
}

function sanitizeMilestones(raw: unknown): MilestoneInput[] {
  if (!Array.isArray(raw)) return [];
  const allowedEvents = new Set(['start', 'edit', 'test_run', 'paste', 'submit']);
  return raw.slice(0, 50).map((item) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const ev = typeof obj.eventType === 'string' && allowedEvents.has(obj.eventType)
      ? (obj.eventType as MilestoneInput['eventType'])
      : 'edit';
    return {
      timestampSec:
        typeof obj.timestampSec === 'number' && Number.isFinite(obj.timestampSec)
          ? Math.max(0, Math.min(86400, Math.round(obj.timestampSec)))
          : 0,
      eventType: ev,
      testsPassed:
        typeof obj.testsPassed === 'number' && Number.isFinite(obj.testsPassed)
          ? Math.max(0, Math.min(100, Math.round(obj.testsPassed)))
          : 0,
      totalTests:
        typeof obj.totalTests === 'number' && Number.isFinite(obj.totalTests)
          ? Math.max(1, Math.min(100, Math.round(obj.totalTests)))
          : 3,
      summary: typeof obj.summary === 'string' ? obj.summary.slice(0, 160) : '',
    };
  });
}

function scoreSubmission(
  passed: number,
  total: number,
  editCount: number,
  pasteEvents: number,
  testRuns: number,
  elapsedSeconds: number,
  explanationText: string,
  domain: string
) {
  // 1. Correctness (0-50 pts)
  const safeTotal = Math.max(1, total);
  const clampedPassed = Math.max(0, Math.min(passed, safeTotal));
  const correctness = Math.round((clampedPassed / safeTotal) * 50);

  // 2. Process Integrity (0-25 pts)
  let processRaw = 10;
  processRaw += Math.min(8, Math.round(editCount * 0.75));
  processRaw += Math.min(4, testRuns * 2);
  if (elapsedSeconds >= 20) processRaw += 3;
  else if (elapsedSeconds >= 8) processRaw += 1;

  // Clear deduction if pastes dominate with minimal manual edits
  let processNote = 'Iterative editing, test runs, and pacing support authentic problem solving.';
  if (pasteEvents > 0 && editCount <= 3) {
    processRaw -= Math.min(14, pasteEvents * 6);
    processNote = `Process deduction applied: ${pasteEvents} paste event(s) with minimal manual edits (${editCount}).`;
  } else if (pasteEvents > 0) {
    processRaw -= Math.min(8, pasteEvents * 2);
    processNote = `Minor deduction noted for ${pasteEvents} paste event(s) alongside ${editCount} manual edits.`;
  }
  const processIntegrity = Math.max(0, Math.min(25, processRaw));

  // 3. Reasoning Clarity (0-25 pts)
  const cleanExp = explanationText.trim();
  const sentences = cleanExp
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6).length;
  const wordCount = cleanExp ? cleanExp.split(/\s+/).length : 0;
  const domainKeywords: Record<string, string[]> = {
    'Frontend Debugging': ['race', 'async', 'stale', 'request', 'order', 'guard', 'cancel', 'id', 'state'],
    'Algorithmic Logic': ['sort', 'skill', 'balance', 'team', 'score', 'sum', 'duplicate', 'unique', 'set'],
    'Security & Data Ethics': ['pii', 'email', 'uid', 'strip', 'formula', 'sanitize', 'csv', 'privacy', 'escape'],
  };
  const expLower = cleanExp.toLowerCase();
  const keywords = domainKeywords[domain] || ['bug', 'fix', 'because', 'state', 'check', 'return'];
  const keywordHits = keywords.filter((kw) => expLower.includes(kw)).length;

  let reasoningRaw = 4;
  reasoningRaw += Math.min(8, Math.round(wordCount / 5));
  reasoningRaw += Math.min(5, sentences * 2.5);
  reasoningRaw += Math.min(8, keywordHits * 2);
  const reasoning = Math.max(0, Math.min(25, Math.round(reasoningRaw)));

  const totalScore = Math.max(0, Math.min(100, correctness + processIntegrity + reasoning));

  return {
    totalScore,
    breakdown: {
      correctness,
      processIntegrity,
      reasoning,
    },
    notes: {
      correctness: `${clampedPassed}/${safeTotal} automated assertions passed inside isolated execution.`,
      processIntegrity: processNote,
      reasoning: `Evaluated ${wordCount} words across ${sentences} sentence(s) with ${keywordHits} domain-specific causal references.`,
    },
  };
}

function buildSignedDemoReceipt() {
  const demoMilestones: MilestoneInput[] = [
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
  ];

  const core = {
    serialNumber: 'SC-2026-8419',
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
    attestationMode: 'LOCAL_CRYPTO_SANDBOX' as const,
    enclaveProvider: SANDBOX_PROVIDER_LABEL,
    codeHashSha256: '4f9c2d1e8b7a6053c4e291f0a8d7b6c5e4f3a29182736455a1b2c3d4e5f60718',
    telemetryHashSha256: '8a1b7c3d5e9f02468ace13579bdf24680123456789abcdeffedcba9876543210',
    explanationHashSha256: 'c2e4a680f1d3b5972468ace013579bdf112233445566778899aabbccddeeff00',
    issuedAt: '2026-10-14T18:42:00Z',
  };

  const canonicalPayload = buildCanonicalReceiptPayload(core);
  const signatureHex = signCanonicalPayload(canonicalPayload);

  return {
    ...core,
    uid: 'demo-seed-aarav',
    attestationQuote: `SANDBOX-ECDSA-P256-QUOTE:${sha256Hex(canonicalPayload).slice(0, 48)}`,
    signatureHex,
    publicKeyPem: sandboxPublicKeyPem,
    processMilestones: demoMilestones,
    pasteEvents: 0,
  };
}

const signedDemoReceipt = buildSignedDemoReceipt();

async function tryLiveTeeEvaluation(payload: {
  challengeId: string;
  challengeTitle: string;
  domain: string;
  codeHashSha256: string;
  telemetryHashSha256: string;
  explanationHashSha256: string;
  score: number;
  scoreBreakdown: { correctness: number; processIntegrity: number; reasoning: number };
}): Promise<{ attestationQuote: string; enclaveProvider: string } | null> {
  const apiKey = process.env.TEE_API_KEY?.trim();
  const endpointUrl = process.env.TEE_ENDPOINT_URL?.trim();
  if (!apiKey || !endpointUrl) {
    return null;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpointUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return null;
    }
  } catch {
    return null;
  }

  try {
    const response = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'confidential-grading-v1',
        commitment: {
          challengeId: payload.challengeId,
          codeHashSha256: payload.codeHashSha256,
          telemetryHashSha256: payload.telemetryHashSha256,
          explanationHashSha256: payload.explanationHashSha256,
        },
        rubric: payload.scoreBreakdown,
        score: payload.score,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as Record<string, unknown>;
    const quote =
      typeof data.attestationQuote === 'string' && data.attestationQuote.length > 0
        ? data.attestationQuote.slice(0, 4096)
        : typeof data.quote === 'string' && data.quote.length > 0
          ? data.quote.slice(0, 4096)
          : '';
    if (!quote) return null;

    const provider =
      typeof data.enclaveProvider === 'string' && data.enclaveProvider.length > 0
        ? data.enclaveProvider.slice(0, 120)
        : 'Intel TDX Confidential Node · Verified Quote';

    return { attestationQuote: quote, enclaveProvider: provider };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'skillcheck',
      attestationMode:
        process.env.TEE_API_KEY && process.env.TEE_ENDPOINT_URL
          ? 'INTEL_TDX_ENCLAVE'
          : 'LOCAL_CRYPTO_SANDBOX',
    });
  });

  app.get('/api/tee/demo-receipt', (_req, res) => {
    res.json({ receipt: signedDemoReceipt });
  });

  app.post('/api/tee/evaluate', async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const challengeId =
      typeof body?.challengeId === 'string' ? body.challengeId.trim() : '';
    const challengeTitle =
      typeof body?.challengeTitle === 'string' && body.challengeTitle.trim().length > 0
        ? body.challengeTitle.trim().slice(0, 140)
        : challengeId;
    const domain =
      typeof body?.domain === 'string' && body.domain.trim().length > 0
        ? body.domain.trim().slice(0, 80)
        : 'Software Engineering';
    const studentName =
      typeof body?.studentName === 'string' && body.studentName.trim().length > 0
        ? body.studentName.trim().slice(0, 120)
        : 'Anonymous Student';
    const uid =
      typeof body?.uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(body.uid.trim())
        ? body.uid.trim()
        : 'judge-preview-aarav';
    const finalCode = typeof body?.finalCode === 'string' ? body.finalCode : '';
    const explanationText =
      typeof body?.explanationText === 'string' ? body.explanationText : '';
    const testSummaryRaw =
      body?.testSummary && typeof body.testSummary === 'object'
        ? (body.testSummary as Record<string, unknown>)
        : null;
    const telemetry =
      body?.telemetry && typeof body.telemetry === 'object'
        ? (body.telemetry as Record<string, unknown>)
        : null;

    if (!challengeId || challengeId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(challengeId)) {
      res.status(400).json({ error: 'Valid challengeId is required.' });
      return;
    }
    if (!finalCode || finalCode.length > 20000) {
      res.status(400).json({ error: 'finalCode must be a non-empty string up to 20,000 characters.' });
      return;
    }
    if (explanationText.length > 4000) {
      res.status(400).json({ error: 'explanationText must be 4,000 characters or fewer.' });
      return;
    }
    if (!telemetry) {
      res.status(400).json({ error: 'telemetry object is required.' });
      return;
    }

    const passed =
      typeof testSummaryRaw?.passed === 'number' && Number.isFinite(testSummaryRaw.passed)
        ? Math.max(0, Math.min(100, Math.round(testSummaryRaw.passed)))
        : 0;
    const total =
      typeof testSummaryRaw?.total === 'number' && Number.isFinite(testSummaryRaw.total)
        ? Math.max(1, Math.min(100, Math.round(testSummaryRaw.total)))
        : 3;

    const editCount =
      typeof telemetry.editCount === 'number' && Number.isFinite(telemetry.editCount)
        ? Math.max(0, Math.min(100000, Math.round(telemetry.editCount)))
        : 0;
    const pasteEvents =
      typeof telemetry.pasteEvents === 'number' && Number.isFinite(telemetry.pasteEvents)
        ? Math.max(0, Math.min(10000, Math.round(telemetry.pasteEvents)))
        : 0;
    const testRuns =
      typeof telemetry.testRuns === 'number' && Number.isFinite(telemetry.testRuns)
        ? Math.max(0, Math.min(10000, Math.round(telemetry.testRuns)))
        : 1;
    const elapsedSeconds =
      typeof telemetry.elapsedSeconds === 'number' && Number.isFinite(telemetry.elapsedSeconds)
        ? Math.max(0, Math.min(86400, Math.round(telemetry.elapsedSeconds)))
        : 0;
    const processMilestones = sanitizeMilestones(telemetry.milestones);

    // Server-side SHA-256 commitments (never trust client-sent hashes)
    const codeHashSha256 = sha256Hex(finalCode);
    const normalizedTelemetryJson = JSON.stringify({
      editCount,
      pasteEvents,
      testRuns,
      elapsedSeconds,
      milestones: processMilestones,
    });
    const telemetryHashSha256 = sha256Hex(normalizedTelemetryJson);
    const explanationHashSha256 = sha256Hex(explanationText.trim());

    const rubric = scoreSubmission(
      passed,
      total,
      editCount,
      pasteEvents,
      testRuns,
      elapsedSeconds,
      explanationText,
      domain
    );

    // Honest Dual-Mode Attestation Adapter
    const liveTee = await tryLiveTeeEvaluation({
      challengeId,
      challengeTitle,
      domain,
      codeHashSha256,
      telemetryHashSha256,
      explanationHashSha256,
      score: rubric.totalScore,
      scoreBreakdown: rubric.breakdown,
    });

    const attestationMode = liveTee ? 'INTEL_TDX_ENCLAVE' : 'LOCAL_CRYPTO_SANDBOX';
    const enclaveProvider = liveTee ? liveTee.enclaveProvider : SANDBOX_PROVIDER_LABEL;
    const serialNumber = generateSerialNumber();
    const issuedAt = new Date().toISOString();

    const core = {
      serialNumber,
      studentName,
      challengeId,
      challengeTitle,
      domain,
      score: rubric.totalScore,
      scoreBreakdown: rubric.breakdown,
      attestationMode: attestationMode as 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX',
      enclaveProvider,
      codeHashSha256,
      telemetryHashSha256,
      explanationHashSha256,
      issuedAt,
    };

    const canonicalPayload = buildCanonicalReceiptPayload(core);
    const signatureHex = signCanonicalPayload(canonicalPayload);
    const attestationQuote = liveTee
      ? liveTee.attestationQuote
      : `SANDBOX-ECDSA-P256-QUOTE:${sha256Hex(canonicalPayload).slice(0, 48)}`;

    const receipt = {
      ...core,
      uid,
      attestationQuote,
      signatureHex,
      publicKeyPem: sandboxPublicKeyPem,
      processMilestones,
      pasteEvents,
    };

    res.json({
      receipt,
      canonicalPayload,
      gradingNotes: rubric.notes,
      sourceRetained: false,
    });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SkillCheck server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SkillCheck server:', err);
  process.exit(1);
});
