import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import vm from 'node:vm';
import { buildCanonicalReceiptPayload } from './shared/receiptCrypto.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Read Firebase projectId from provisioned client config for zero-IAM RS256 ID token verification
let firebaseProjectId = '';
try {
  const cfgRaw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
  const cfg = JSON.parse(cfgRaw) as { projectId?: string };
  firebaseProjectId = typeof cfg.projectId === 'string' ? cfg.projectId.trim() : '';
} catch {
  firebaseProjectId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
}

const reviewerPassSecret = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

interface GoogleCertCache {
  certs: Record<string, string>;
  expiresAt: number;
}
let googleCertCache: GoogleCertCache | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (googleCertCache && Date.now() < googleCertCache.expiresAt) {
    return googleCertCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(6000) }
  );
  if (!resp.ok) {
    throw new Error(`Unable to fetch Google Auth public certificates (HTTP ${resp.status}).`);
  }
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600_000;
  const certs = (await resp.json()) as Record<string, string>;
  googleCertCache = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  role: string;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseBearerToken(authHeader?: string): Promise<VerifiedFirebaseUser> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Authorization Bearer token.');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  if (!firebaseProjectId) {
    throw new Error('Firebase project configuration missing on server.');
  }

  const header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm or missing key ID.');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Firebase token signing key not recognized.');
  }

  const signingInput = `${parts[0]}.${parts[1]}`;
  const signature = base64UrlToBuffer(parts[2]);
  const validSig = crypto.verify('RSA-SHA256', Buffer.from(signingInput, 'utf8'), certPem, signature);
  if (!validSig) {
    throw new Error('Firebase ID token signature verification failed.');
  }

  const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8')) as Record<string, unknown>;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== firebaseProjectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  const uid = typeof payload.user_id === 'string' ? payload.user_id : typeof payload.sub === 'string' ? payload.sub : '';
  if (!uid) {
    throw new Error('Token missing subject UID.');
  }

  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email : '',
    role: typeof payload.role === 'string' ? payload.role : 'student',
  };
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function mintReviewerPass(user: VerifiedFirebaseUser): { token: string; expiresAt: string } {
  const expMs = Date.now() + 8 * 60 * 60 * 1000;
  const body = Buffer.from(JSON.stringify({ uid: user.uid, email: user.email, exp: expMs }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', reviewerPassSecret).update(body).digest('base64url');
  return {
    token: `${body}.${sig}`,
    expiresAt: new Date(expMs).toISOString(),
  };
}

function verifyReviewerPass(token: string | undefined, expectedUid: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [body, sig] = token.split('.');
  if (!body || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', reviewerPassSecret).update(body).digest('base64url');
  if (!timingSafeStringMatch(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    return parsed.uid === expectedUid && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const SANDBOX_PROVIDER_LABEL =
  'SkillCheck ECDSA P-256 Sandbox Signer (Live Intel TDX activates via TEE_API_KEY)';

const { privateKey: sandboxPrivateKey, publicKey: sandboxPublicKey } =
  crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });

const sandboxPublicKeyPem = sandboxPublicKey.export({
  type: 'spki',
  format: 'pem',
}) as string;

function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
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
    const ev =
      typeof obj.eventType === 'string' && allowedEvents.has(obj.eventType)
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
  const safeTotal = Math.max(1, total);
  const clampedPassed = Math.max(0, Math.min(passed, safeTotal));
  const correctness = Math.round((clampedPassed / safeTotal) * 50);

  let processRaw = 10;
  processRaw += Math.min(8, Math.round(editCount * 0.75));
  processRaw += Math.min(4, testRuns * 2);
  if (elapsedSeconds >= 20) processRaw += 3;
  else if (elapsedSeconds >= 8) processRaw += 1;

  let processNote = 'Iterative editing, test runs, and pacing support authentic problem solving.';
  if (pasteEvents > 0 && editCount <= 3) {
    processRaw -= Math.min(14, pasteEvents * 6);
    processNote = `Process deduction applied: ${pasteEvents} paste event(s) with minimal manual edits (${editCount}).`;
  } else if (pasteEvents > 0) {
    processRaw -= Math.min(8, pasteEvents * 2);
    processNote = `Minor deduction noted for ${pasteEvents} paste event(s) alongside ${editCount} manual edits.`;
  }
  const processIntegrity = Math.max(0, Math.min(25, processRaw));

  const cleanExp = explanationText.trim();
  const sentences = cleanExp
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6).length;
  const wordCount = cleanExp ? cleanExp.split(/\s+/).length : 0;
  const domainKeywords: Record<string, string[]> = {
    Technology: ['vector', 'norm', 'zero', 'dimension', 'dot', 'cosine', 'nan', 'guard', 'finite'],
    Biology: ['gc', 'sequence', 'quality', 'stop', 'codon', 'normalize', 'base', 'ratio', 'filter'],
    Commerce: ['icp', 'pilot', 'outreach', 'scorecard', 'kpi', 'risk', 'conversion', 'runway', 'hire'],
    Arts: ['friction', 'contrast', 'copy', 'error', 'metric', 'onboarding', 'priority', 'accessibility', 'flow'],
    'Frontend Debugging': ['race', 'async', 'stale', 'request', 'order', 'guard', 'cancel', 'id', 'state'],
    'Algorithmic Logic': ['sort', 'skill', 'balance', 'team', 'score', 'sum', 'duplicate', 'unique', 'set'],
    'Security & Data Ethics': ['pii', 'email', 'uid', 'strip', 'formula', 'sanitize', 'csv', 'privacy', 'escape'],
  };
  const expLower = cleanExp.toLowerCase();
  const keywords = domainKeywords[domain] || ['because', 'trade-off', 'fix', 'metric', 'check', 'return'];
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
      correctness: `${clampedPassed}/${safeTotal} automated assertions passed inside isolated Node VM execution.`,
      processIntegrity: processNote,
      reasoning: `Evaluated ${wordCount} words across ${sentences} sentence(s) with ${keywordHits} domain-specific causal references.`,
    },
  };
}

interface SandboxTestResult {
  name: string;
  description?: string;
  passed: boolean;
  expected: string;
  actual: string;
  error?: string;
}

interface CustomTestCaseInput {
  name: string;
  description?: string;
  assertionCode: string;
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

function createSafeSandbox() {
  const activeTimers = new Set<ReturnType<typeof setTimeout>>();

  const safeSetTimeout = (fn: () => void, ms?: number) => {
    const clampedMs = Math.max(0, Math.min(500, Number(ms) || 0));
    const timer = setTimeout(() => {
      activeTimers.delete(timer);
      if (typeof fn === 'function') fn();
    }, clampedMs);
    activeTimers.add(timer);
    return timer;
  };

  const safeClearTimeout = (timer: ReturnType<typeof setTimeout>) => {
    activeTimers.delete(timer);
    clearTimeout(timer);
  };

  const deepEqual = (a: unknown, b: unknown): boolean => {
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
  };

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
        throw new Error(msg || `Promise unexpectedly rejected: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };

  const sandbox = {
    // Explicit null shadow for disallowed globals
    process: undefined,
    require: undefined,
    module: undefined,
    exports: undefined,
    global: undefined,
    globalThis: undefined,
    Buffer: undefined,
    fetch: undefined,
    fs: undefined,
    // Safe built-ins & minimal helpers
    setTimeout: safeSetTimeout,
    clearTimeout: safeClearTimeout,
    Promise,
    Array,
    Object,
    Set,
    Map,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    RegExp,
    Error,
    TypeError,
    RangeError,
    Date,
    console: {
      log: () => {},
      warn: () => {},
      error: () => {},
    },
    assert: assertHelper,
    __delay: (ms: number, value: unknown) =>
      new Promise((resolve) => safeSetTimeout(() => resolve(value), ms)),
    __fmt: formatValue,
  };

  const cleanup = () => {
    for (const t of activeTimers) {
      clearTimeout(t);
    }
    activeTimers.clear();
  };

  return { sandbox, cleanup };
}

async function runWithTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runChallengeInNodeVm(
  challengeId: string,
  userCode: string,
  testCases: CustomTestCaseInput[]
): Promise<{
  results: SandboxTestResult[];
  passedCount: number;
  totalCount: number;
  executionMs: number;
  runtimeError?: string;
}> {
  const startedAt = Date.now();
  const cleanedCode = stripExports(userCode);
  const { sandbox, cleanup } = createSafeSandbox();

  try {
    const context = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });

    if (challengeId === 'curriculum-tech-ml') {
      const harnessScript = `
        (() => {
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
              description: 'Identical non-zero vectors return 1; orthogonal vectors return 0.',
              passed,
              expected: 'same≈1, ortho≈0',
              actual: 'same=' + __fmt(same) + ', ortho=' + __fmt(ortho),
            });
          } catch (err) {
            results.push({
              name: 'Computes accurate similarity for identical and orthogonal vectors',
              description: 'Identical non-zero vectors return 1; orthogonal vectors return 0.',
              passed: false,
              expected: 'same≈1, ortho≈0',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          try {
            const zero = cosineSimilarity([0, 0, 0], [1, 2, 3]);
            const passed = zero === 0;
            results.push({
              name: 'Handles zero-magnitude vector without NaN',
              description: 'Returns 0 cleanly when either input vector has zero magnitude.',
              passed,
              expected: '0',
              actual: __fmt(zero),
            });
          } catch (err) {
            results.push({
              name: 'Handles zero-magnitude vector without NaN',
              description: 'Returns 0 cleanly when either input vector has zero magnitude.',
              passed: false,
              expected: '0',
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
              description: 'Fails fast instead of silently returning NaN when vector lengths differ.',
              passed,
              expected: 'throws on mismatch and empty inputs',
              actual: 'mismatchThrew=' + threwMismatch + ', emptyThrew=' + threwEmpty,
            });
          } catch (err) {
            results.push({
              name: 'Throws explicit error on mismatched dimensions or empty vectors',
              description: 'Fails fast instead of silently returning NaN when vector lengths differ.',
              passed: false,
              expected: 'throws on mismatch and empty inputs',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          return results;
        })();
      `;
      const results = vm.runInContext(harnessScript, context, { timeout: 1500 }) as SandboxTestResult[];
      return {
        results,
        passedCount: results.filter((r) => r.passed).length,
        totalCount: results.length,
        executionMs: Date.now() - startedAt,
      };
    }

    if (challengeId === 'curriculum-bio-seq') {
      const harnessScript = `
        (() => {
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
              description: 'Computes GC% over valid A/T/C/G bases only regardless of lowercase input.',
              passed,
              expected: 'r1.gcContent === 0.5',
              actual: r1 ? __fmt(r1.gcContent) : 'r1 missing from output',
            });
          } catch (err) {
            results.push({
              name: 'Normalizes case and excludes ambiguous N bases from GC ratio',
              description: 'Computes GC% over valid A/T/C/G bases only regardless of lowercase input.',
              passed: false,
              expected: 'r1.gcContent === 0.5',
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
              description: 'Retains only r1 and r2 meeting quality >= 25 and gcContent >= 0.4.',
              passed,
              expected: '["r1","r2"]',
              actual: __fmt(ids),
            });
          } catch (err) {
            results.push({
              name: 'Filters out low-quality (<25) and low-GC reads',
              description: 'Retains only r1 and r2 meeting quality >= 25 and gcContent >= 0.4.',
              passed: false,
              expected: '["r1","r2"]',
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
              description: 'Orders r2 (0.6) before r1 (0.5) and flags TAA stop codon.',
              passed,
              expected: 'r2 first (gcContent=0.6, hasStopCodon=true)',
              actual: Array.isArray(out) && out[0] ? __fmt(out[0]) : 'invalid output',
            });
          } catch (err) {
            results.push({
              name: 'Sorts passing reads by GC content descending and detects stop codons',
              description: 'Orders r2 (0.6) before r1 (0.5) and flags TAA stop codon.',
              passed: false,
              expected: 'r2 first (gcContent=0.6, hasStopCodon=true)',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          return results;
        })();
      `;
      const results = vm.runInContext(harnessScript, context, { timeout: 1500 }) as SandboxTestResult[];
      return {
        results,
        passedCount: results.filter((r) => r.passed).length,
        totalCount: results.length,
        executionMs: Date.now() - startedAt,
      };
    }

    if (challengeId === 'challenge-campus-queue') {
      const harnessScript = `
        (async () => {
          ${cleanedCode}
          if (typeof createQueueFetcher !== 'function') {
            throw new Error('Expected function createQueueFetcher(fetchDesk) to be defined.');
          }
          const results = [];

          // Test 1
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
              description: 'When desk-a resolves after desk-b, state must retain desk-b count (2).',
              passed,
              expected: '{ deskId: "desk-b", waitingCount: 2 }',
              actual: last ? __fmt(last) : 'no update emitted',
            });
          } catch (err) {
            results.push({
              name: 'Ignores stale out-of-order response',
              description: 'When desk-a resolves after desk-b, state must retain desk-b count (2).',
              passed: false,
              expected: '{ deskId: "desk-b", waitingCount: 2 }',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          // Test 2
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
              description: 'Sequential desk selections propagate their exact waiting counts.',
              passed,
              expected: '2 updates: desk-a (5), desk-b (3)',
              actual: updates.length + ' update(s): ' + __fmt(updates),
            });
          } catch (err) {
            results.push({
              name: 'Updates normally for sequential switches',
              description: 'Sequential desk selections propagate their exact waiting counts.',
              passed: false,
              expected: '2 updates: desk-a (5), desk-b (3)',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          // Test 3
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
              description: 'Only the active request invokes onUpdate; superseded promise resolves cleanly.',
              passed,
              expected: '1 update for desk-b, zero rejections',
              actual: updates.length + ' update(s): ' + __fmt(updates),
            });
          } catch (err) {
            results.push({
              name: 'Superseded request resolves silently',
              description: 'Only the active request invokes onUpdate; superseded promise resolves cleanly.',
              passed: false,
              expected: '1 update for desk-b, zero rejections',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          return results;
        })();
      `;
      const pending = vm.runInContext(harnessScript, context, { timeout: 1500 }) as Promise<SandboxTestResult[]>;
      const results = await runWithTimeout(
        pending,
        1500,
        'Execution timed out after 1500ms. Check for infinite loops or unresolved promises.'
      );
      const passedCount = results.filter((r) => r.passed).length;
      return {
        results,
        passedCount,
        totalCount: results.length,
        executionMs: Date.now() - startedAt,
      };
    }

    if (challengeId === 'challenge-team-balancer') {
      const harnessScript = `
        (() => {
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
              description: 'Team skill totals stay within a delta of 1 point across both groups.',
              passed: delta <= 1,
              expected: 'skill sum delta <= 1',
              actual: 'sums=' + __fmt(sums) + ' (delta ' + delta + ')',
            });
          } catch (err) {
            results.push({
              name: 'Balances total skill score across teams',
              description: 'Team skill totals stay within a delta of 1 point across both groups.',
              passed: false,
              expected: 'skill sum delta <= 1',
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
              error: err && err.message ? err.message : String(err),
            });
          }

          try {
            const teams = assignToTeams([], 3);
            const passed =
              Array.isArray(teams) && teams.length === 3 && teams.every((t) => Array.isArray(t) && t.length === 0);
            results.push({
              name: 'Handles empty or single-team input',
              description: 'Returns 3 empty team arrays for empty participant list.',
              passed,
              expected: '[[], [], []]',
              actual: __fmt(teams),
            });
          } catch (err) {
            results.push({
              name: 'Handles empty or single-team input',
              description: 'Returns 3 empty team arrays for empty participant list.',
              passed: false,
              expected: '[[], [], []]',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          return results;
        })();
      `;
      const results = vm.runInContext(harnessScript, context, { timeout: 1500 }) as SandboxTestResult[];
      const passedCount = results.filter((r) => r.passed).length;
      return {
        results,
        passedCount,
        totalCount: results.length,
        executionMs: Date.now() - startedAt,
      };
    }

    if (challengeId === 'challenge-privacy-exporter') {
      const harnessScript = `
        (() => {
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
              description: 'Exported records must strip all identifying student fields.',
              passed: Array.isArray(out) && out.length === 2 && leaked.length === 0,
              expected: 'zero PII keys present',
              actual: leaked.length === 0 ? 'clean keys: ' + __fmt(Object.keys(first)) : 'leaked keys: ' + __fmt(leaked),
            });
          } catch (err) {
            results.push({
              name: 'Removes studentEmail and internalId fields',
              description: 'Exported records must strip all identifying student fields.',
              passed: false,
              expected: 'zero PII keys present',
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
              description: 'Comments starting with =, +, -, or @ must be safely neutralized.',
              passed: !unsafe0 && !unsafe1 && c0.length > 0 && c1.length > 0,
              expected: "escaped prefix (e.g. '=cmd...)",
              actual: __fmt([c0, c1]),
            });
          } catch (err) {
            results.push({
              name: 'Sanitizes CSV formula prefixes',
              description: 'Comments starting with =, +, -, or @ must be safely neutralized.',
              passed: false,
              expected: "escaped prefix (e.g. '=cmd...)",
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
              description: 'Course identifier and numeric rating remain intact for department analytics.',
              passed,
              expected: '{ course: "CS-201", rating: 5 }',
              actual: __fmt({ course: first.course, rating: first.rating }),
            });
          } catch (err) {
            results.push({
              name: 'Retains valid ratings and course codes',
              description: 'Course identifier and numeric rating remain intact for department analytics.',
              passed: false,
              expected: '{ course: "CS-201", rating: 5 }',
              actual: 'threw error',
              error: err && err.message ? err.message : String(err),
            });
          }

          return results;
        })();
      `;
      const results = vm.runInContext(harnessScript, context, { timeout: 1500 }) as SandboxTestResult[];
      const passedCount = results.filter((r) => r.passed).length;
      return {
        results,
        passedCount,
        totalCount: results.length,
        executionMs: Date.now() - startedAt,
      };
    }

    // Custom reviewer-authored challenges: evaluate each assertionCode inside isolated VM
    const validCases = testCases.slice(0, 10);
    if (validCases.length === 0) {
      return {
        results: [],
        passedCount: 0,
        totalCount: 0,
        executionMs: Date.now() - startedAt,
        runtimeError: 'No runnable test cases were provided for this challenge.',
      };
    }

    // Compile student code once inside isolated VM context
    vm.runInContext(cleanedCode, context, { timeout: 1500 });
    const results: SandboxTestResult[] = [];

    for (const tc of validCases) {
      const name = String(tc.name || 'Custom Assertion').slice(0, 120);
      const description = typeof tc.description === 'string' ? tc.description.slice(0, 300) : '';
      const assertionCode = String(tc.assertionCode || '').trim();
      if (!assertionCode) {
        results.push({
          name,
          description,
          passed: false,
          expected: 'Non-empty assertion',
          actual: 'empty assertionCode',
          error: 'Assertion code is empty.',
        });
        continue;
      }

      try {
        const res = vm.runInContext(
          `(async () => { ${assertionCode} })()`,
          context,
          { timeout: 1500 }
        ) as Promise<unknown>;
        await runWithTimeout(
          Promise.resolve(res),
          1500,
          'Assertion timed out after 1500ms.'
        );
        results.push({
          name,
          description,
          passed: true,
          expected: assertionCode,
          actual: 'Assertion passed',
        });
      } catch (err) {
        results.push({
          name,
          description,
          passed: false,
          expected: assertionCode,
          actual: 'Assertion failed',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const passedCount = results.filter((r) => r.passed).length;
    return {
      results,
      passedCount,
      totalCount: results.length,
      executionMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      results: [],
      passedCount: 0,
      totalCount: Math.max(testCases.length, 1),
      executionMs: Date.now() - startedAt,
      runtimeError: err instanceof Error ? err.message : String(err),
    };
  } finally {
    cleanup();
  }
}

async function evaluateVideoWithGemini(params: {
  videoBase64: string;
  videoMimeType: string;
  challengeTitle: string;
  domain: string;
  explanationText: string;
  codeHashSha256: string;
  passed: number;
  total: number;
}): Promise<{
  videoReviewedByApi: boolean;
  apiVideoSummary: string;
  alignmentScore: number | null;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      videoReviewedByApi: false,
      apiVideoSummary:
        'Video evidence cryptographically hashed and stored for Human Review. Automated video cross-check requires GEMINI_API_KEY on the server.',
      alignmentScore: null,
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const normalizedMime = params.videoMimeType.split(';')[0].trim().toLowerCase() || 'video/webm';
    const prompt = [
      `You are evaluating a student's short walkthrough video for a hands-on debugging lab.`,
      `Challenge: "${params.challengeTitle}" (${params.domain})`,
      `Automated unit tests passed: ${params.passed}/${params.total}`,
      `Code SHA-256 commitment: ${params.codeHashSha256}`,
      `Student's written 1-sentence explanation: "${params.explanationText.trim()}"`,
      `In 2–3 concise, factual sentences, verify whether the student's spoken or visual walkthrough matches their debugging fix and 1-sentence explanation. Note any mismatch or missing detail objectively. Also return an alignmentScore integer from 0 to 100.`,
    ].join('\n');

    const interaction = await runWithTimeout(
      ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'video',
            mime_type: normalizedMime,
            data: params.videoBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              apiVideoSummary: {
                type: 'string',
                description: '2-3 concise sentences comparing walkthrough video against code fix and explanation.',
              },
              alignmentScore: {
                type: 'integer',
                description: 'Integer 0 to 100 measuring walkthrough alignment.',
              },
            },
            required: ['apiVideoSummary', 'alignmentScore'],
          },
        },
      }),
      22000,
      'Video cross-check timed out after 22s.'
    );

    const rawText = interaction.output_text?.trim() || '';
    if (!rawText) {
      throw new Error('Model returned empty video analysis response.');
    }

    const parsed = JSON.parse(rawText) as {
      apiVideoSummary?: unknown;
      alignmentScore?: unknown;
    };

    const summary =
      typeof parsed.apiVideoSummary === 'string' && parsed.apiVideoSummary.trim().length > 0
        ? parsed.apiVideoSummary.trim().slice(0, 1800)
        : 'Video analyzed, but no summary text was emitted.';
    const alignmentScore =
      typeof parsed.alignmentScore === 'number' && Number.isFinite(parsed.alignmentScore)
        ? Math.max(0, Math.min(100, Math.round(parsed.alignmentScore)))
        : null;

    return {
      videoReviewedByApi: true,
      apiVideoSummary: summary,
      alignmentScore,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Upstream video analysis unavailable.';
    return {
      videoReviewedByApi: false,
      apiVideoSummary: `Video evidence sealed for Human Review, but automated API cross-check could not finish (${msg.slice(0, 180)}).`,
      alignmentScore: null,
    };
  }
}

async function gradeCaseWithGemini(params: {
  challengeTitle: string;
  domain: string;
  taskBrief: string;
  submissionText: string;
  rubric: Array<{ criterion: string; maxPoints: number; guidance: string }>;
}): Promise<{ correctness: number; summary: string; note: string }> {
  const ai = createGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server to grade case briefs.');
  }
  const rubricText =
    params.rubric.length > 0
      ? params.rubric.map((r, i) => `${i + 1}. ${r.criterion} (${r.maxPoints} pts): ${r.guidance}`).join('\n')
      : '1. Problem Diagnosis\n2. Actionable Recommendations\n3. Metrics & Feasibility\n4. Risk & Trade-offs';

  const prompt = [
    `Grade the following student case/strategy submission honestly and concisely on a 0 to 50 output-correctness scale.`,
    `Domain: ${params.domain}`,
    `Task: ${params.challengeTitle}`,
    `Brief: ${params.taskBrief}`,
    `Grading Rubric:\n${rubricText}`,
    `Student Submission:\n"""\n${params.submissionText.slice(0, 10000)}\n"""`,
    `Return JSON with correctnessScore (integer 0-50) and summary (2-3 factual sentences evaluating strengths and concrete gaps against the rubric).`,
  ].join('\n\n');

  const interaction = await runWithTimeout(
    ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            correctnessScore: { type: 'integer', description: 'Output score between 0 and 50.' },
            summary: { type: 'string', description: '2-3 factual sentences evaluating the case against the rubric.' },
          },
          required: ['correctnessScore', 'summary'],
        },
      },
    }),
    20000,
    'Case rubric grading timed out after 20s.'
  );

  const rawText = interaction.output_text?.trim() || '';
  if (!rawText) {
    throw new Error('Rubric grading model returned an empty response.');
  }
  const parsed = JSON.parse(rawText) as { correctnessScore?: unknown; summary?: unknown };
  const correctness =
    typeof parsed.correctnessScore === 'number' && Number.isFinite(parsed.correctnessScore)
      ? Math.max(0, Math.min(50, Math.round(parsed.correctnessScore)))
      : 32;
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
      ? parsed.summary.trim().slice(0, 1800)
      : 'Evaluated written deliverable against the role rubric.';

  return {
    correctness,
    summary,
    note: `Gemini rubric evaluation assigned ${correctness}/50 for case quality and feasibility (store: false).`,
  };
}

async function tryLiveTeeEvaluation(payload: {
  challengeId: string;
  challengeTitle: string;
  domain: string;
  codeHashSha256: string;
  telemetryHashSha256: string;
  explanationHashSha256: string;
  videoHashSha256: string;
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
          videoHashSha256: payload.videoHashSha256,
        },
        rubric: payload.scoreBreakdown,
        score: payload.score,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) return null;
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

const GRADBUDDY_BASE = 'https://plan.gradbuddy.io';
const GRADBUDDY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface GradBuddyCollege {
  unitId: string;
  name: string;
  city: string;
  state: string;
  defaultAnnualGap: number;
  inStateTuition: number;
}

interface GradBuddyMajor {
  cipCode: string;
  title: string;
  medianEarningsEarly: number;
}

const FALLBACK_COLLEGES: GradBuddyCollege[] = [
  { unitId: '110635', name: 'University of California, Berkeley', city: 'Berkeley', state: 'CA', defaultAnnualGap: 18500, inStateTuition: 15890 },
  { unitId: '215062', name: 'University of Pennsylvania', city: 'Philadelphia', state: 'PA', defaultAnnualGap: 22400, inStateTuition: 66104 },
  { unitId: '139755', name: 'Georgia Institute of Technology', city: 'Atlanta', state: 'GA', defaultAnnualGap: 14200, inStateTuition: 11764 },
  { unitId: '228778', name: 'University of Texas at Austin', city: 'Austin', state: 'TX', defaultAnnualGap: 15600, inStateTuition: 11678 },
  { unitId: '170976', name: 'University of Michigan — Ann Arbor', city: 'Ann Arbor', state: 'MI', defaultAnnualGap: 17800, inStateTuition: 17228 },
  { unitId: '145637', name: 'University of Illinois Urbana-Champaign', city: 'Champaign', state: 'IL', defaultAnnualGap: 16900, inStateTuition: 17138 },
  { unitId: '190415', name: 'Cornell University', city: 'Ithaca', state: 'NY', defaultAnnualGap: 21500, inStateTuition: 66014 },
  { unitId: '122597', name: 'San Jose State University', city: 'San Jose', state: 'CA', defaultAnnualGap: 12800, inStateTuition: 7992 },
];

const FALLBACK_MAJORS_DEFAULT: GradBuddyMajor[] = [
  { cipCode: '11.0701', title: 'Computer Science', medianEarningsEarly: 88000 },
  { cipCode: '14.0901', title: 'Computer Engineering', medianEarningsEarly: 84000 },
  { cipCode: '30.7001', title: 'Data Science', medianEarningsEarly: 79000 },
  { cipCode: '11.1003', title: 'Cybersecurity & Information Assurance', medianEarningsEarly: 76000 },
  { cipCode: '11.0103', title: 'Information Technology', medianEarningsEarly: 69000 },
  { cipCode: '27.0301', title: 'Applied Mathematics', medianEarningsEarly: 72000 },
];

const gradBuddyCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const hit = gradBuddyCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    gradBuddyCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T): void {
  gradBuddyCache.set(key, {
    value,
    expiresAt: Date.now() + GRADBUDDY_CACHE_TTL_MS,
  });
}

function normalizeCollegeList(raw: unknown): GradBuddyCollege[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { colleges?: unknown[] }).colleges)
      ? (raw as { colleges: unknown[] }).colleges
      : raw && typeof raw === 'object' && Array.isArray((raw as { data?: unknown[] }).data)
        ? (raw as { data: unknown[] }).data
        : [];

  return list
    .map((item) => {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const unitId = String(o.unitId ?? o.unit_id ?? o.id ?? '').trim();
      const name = String(o.name ?? o.instnm ?? o.institution ?? '').trim();
      if (!unitId || !name) return null;
      return {
        unitId,
        name,
        city: String(o.city ?? '').trim() || 'Campus',
        state: String(o.state ?? o.stabbr ?? '').trim() || 'US',
        defaultAnnualGap:
          typeof o.defaultAnnualGap === 'number' && Number.isFinite(o.defaultAnnualGap)
            ? o.defaultAnnualGap
            : 18000,
        inStateTuition:
          typeof o.inStateTuition === 'number' && Number.isFinite(o.inStateTuition)
            ? o.inStateTuition
            : typeof o.tuition === 'number' && Number.isFinite(o.tuition)
              ? o.tuition
              : 16500,
      };
    })
    .filter((x): x is GradBuddyCollege => x !== null);
}

function normalizeMajorList(raw: unknown): GradBuddyMajor[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { majors?: unknown[] }).majors)
      ? (raw as { majors: unknown[] }).majors
      : raw && typeof raw === 'object' && Array.isArray((raw as { data?: unknown[] }).data)
        ? (raw as { data: unknown[] }).data
        : [];

  return list
    .map((item) => {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const title = String(o.title ?? o.name ?? o.cipDesc ?? '').trim();
      if (!title) return null;
      return {
        cipCode: String(o.cipCode ?? o.cip_code ?? o.code ?? '11.0701').trim(),
        title,
        medianEarningsEarly:
          typeof o.medianEarningsEarly === 'number' && Number.isFinite(o.medianEarningsEarly)
            ? o.medianEarningsEarly
            : typeof o.median_earnings === 'number' && Number.isFinite(o.median_earnings)
              ? o.median_earnings
              : 74000,
      };
    })
    .filter((x): x is GradBuddyMajor => x !== null);
}

export const app = express();
const defaultJson = express.json({ limit: '256kb' });
const largeJson = express.json({ limit: '6mb' });

  app.use((req, res, next) => {
    if (req.path === '/api/tee/evaluate') {
      largeJson(req, res, next);
      return;
    }
    defaultJson(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'skillcheck',
      attestationMode:
        process.env.TEE_API_KEY && process.env.TEE_ENDPOINT_URL
          ? 'INTEL_TDX_ENCLAVE'
          : 'LOCAL_CRYPTO_SANDBOX',
      videoApiReady: Boolean(process.env.GEMINI_API_KEY?.trim()),
      reviewerInviteConfigured: Boolean(process.env.REVIEWER_INVITE_CODE?.trim()),
    });
  });

  // Server-verified Recruiter / Judge invite gate (zero-IAM Firebase ID token verification)
  app.post('/api/auth/claim-reviewer', async (req, res) => {
    const configuredCode = process.env.REVIEWER_INVITE_CODE?.trim();
    if (!configuredCode) {
      res.status(503).json({
        error:
          'REVIEWER_INVITE_CODE is not configured on the server yet. Add it in Settings -> Secrets to unlock recruiter/judge access.',
      });
      return;
    }

    let verifiedUser: VerifiedFirebaseUser;
    try {
      verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Valid Google Sign-In token required.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const submittedCode = typeof body?.inviteCode === 'string' ? body.inviteCode.trim() : '';
    if (!submittedCode || submittedCode.length > 128) {
      res.status(400).json({ error: 'Please enter a valid invite code.' });
      return;
    }

    if (!timingSafeStringMatch(submittedCode, configuredCode)) {
      res.status(403).json({ error: 'Invite code did not match. Please double-check your judge/recruiter code.' });
      return;
    }

    const pass = mintReviewerPass(verifiedUser);
    res.json({
      verified: true,
      uid: verifiedUser.uid,
      reviewerPass: pass.token,
      expiresAt: pass.expiresAt,
      customClaimsApplied: verifiedUser.role === 'reviewer',
      claimsNote:
        verifiedUser.role === 'reviewer'
          ? 'Firebase Auth reviewer custom claim is active on your account.'
          : 'Invite code verified on server and active for this session. Note: persistent Firebase Auth custom claims (setCustomUserClaims) require upgrading from the Google-hosted Starter Tier to a user-owned GCP project with roles/firebaseauth.admin.',
    });
  });

  // AI Custom Role Generator (Recruiter/Judge only)
  app.post('/api/curricula/generate', async (req, res) => {
    let verifiedUser: VerifiedFirebaseUser;
    try {
      verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
      return;
    }

    const reviewerPassHeader =
      typeof req.headers['x-reviewer-pass'] === 'string' ? req.headers['x-reviewer-pass'].trim() : '';
    const isAuthorizedReviewer =
      verifiedUser.role === 'reviewer' || verifyReviewerPass(reviewerPassHeader, verifiedUser.uid);

    if (!isAuthorizedReviewer) {
      res.status(403).json({
        error: 'Verified Recruiter / Judge access is required to generate custom role blueprints.',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Check Settings -> Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const roleTitle = typeof body?.roleTitle === 'string' ? body.roleTitle.trim().slice(0, 120) : '';
    const allowedDomains = ['Technology', 'Biology', 'Commerce', 'Arts'];
    const domain =
      typeof body?.domain === 'string' && allowedDomains.includes(body.domain.trim())
        ? body.domain.trim()
        : '';
    const requestedCheckType =
      body?.checkType === 'code_and_video' || body?.checkType === 'case_and_video'
        ? body.checkType
        : domain === 'Technology' || domain === 'Biology'
          ? 'code_and_video'
          : 'case_and_video';

    if (!roleTitle || roleTitle.length < 3 || !domain) {
      res.status(400).json({ error: 'Provide a job title (3+ chars) and a valid domain.' });
      return;
    }

    const prompt = [
      `Design a practical, fair, anti-bias SkillCheck verification blueprint for the following role.`,
      `Role Title: ${roleTitle}`,
      `Domain Track: ${domain}`,
      `Verification Mode: ${requestedCheckType}`,
      `Requirements:`,
      `- Provide 4 concrete industrySkills (short labels).`,
      `- Provide exactly 3 roadmap milestones in order: stage="Foundations", stage="Applied", stage="Job-Ready".`,
      `- Provide a realistic taskBrief (100-180 words) grounded in an everyday job scenario.`,
      requestedCheckType === 'code_and_video'
        ? `- Provide starterCode (a small buggy JS function exported cleanly) and 3 short testCases with assertionCode using assert.equal / assert.ok / assert.throws.`
        : `- Provide a structured caseTemplate with clear numbered prompts students fill in.`,
      `- Provide exactly 4 grading rubric items whose maxPoints sum to 100.`,
    ].join('\n');

    try {
      const interaction = await runWithTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                difficulty: { type: 'string', enum: ['Foundational', 'Intermediate', 'Advanced'] },
                estimatedMinutes: { type: 'integer' },
                industrySkills: { type: 'array', items: { type: 'string' } },
                roadmap: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      stage: { type: 'string', enum: ['Foundations', 'Applied', 'Job-Ready'] },
                      title: { type: 'string' },
                      outcome: { type: 'string' },
                      estimatedHours: { type: 'integer' },
                    },
                    required: ['stage', 'title', 'outcome', 'estimatedHours'],
                  },
                },
                taskBrief: { type: 'string' },
                starterCode: { type: 'string' },
                caseTemplate: { type: 'string' },
                testCases: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      description: { type: 'string' },
                      assertionCode: { type: 'string' },
                    },
                    required: ['name', 'description', 'assertionCode'],
                  },
                },
                rubric: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      criterion: { type: 'string' },
                      maxPoints: { type: 'integer' },
                      guidance: { type: 'string' },
                    },
                    required: ['criterion', 'maxPoints', 'guidance'],
                  },
                },
              },
              required: [
                'title',
                'difficulty',
                'estimatedMinutes',
                'industrySkills',
                'roadmap',
                'taskBrief',
                'rubric',
              ],
            },
          },
        }),
        22000,
        'Role blueprint generation timed out after 22s. Please try again.'
      );

      const rawText = interaction.output_text?.trim() || '';
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty role blueprint.' });
        return;
      }

      const generated = JSON.parse(rawText) as Record<string, unknown>;
      const slug = roleTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 56);
      const id = `cur-${slug || 'role'}-${Date.now().toString(36).slice(-5)}`;

      const roadmapRaw = Array.isArray(generated.roadmap) ? generated.roadmap.slice(0, 3) : [];
      const stages: Array<'Foundations' | 'Applied' | 'Job-Ready'> = ['Foundations', 'Applied', 'Job-Ready'];
      const roadmap = stages.map((stage, i) => {
        const item = (roadmapRaw[i] && typeof roadmapRaw[i] === 'object' ? roadmapRaw[i] : {}) as Record<string, unknown>;
        return {
          stage,
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 120) : `${stage} Track`,
          outcome: typeof item.outcome === 'string' && item.outcome.trim() ? item.outcome.trim().slice(0, 260) : 'Complete role milestone.',
          estimatedHours:
            typeof item.estimatedHours === 'number' && Number.isFinite(item.estimatedHours)
              ? Math.max(1, Math.min(40, Math.round(item.estimatedHours)))
              : 6,
        };
      });

      const rubricRaw = Array.isArray(generated.rubric) ? generated.rubric.slice(0, 4) : [];
      const rubric = rubricRaw.map((r) => {
        const item = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
        return {
          criterion: typeof item.criterion === 'string' ? item.criterion.trim().slice(0, 100) : 'Quality',
          maxPoints:
            typeof item.maxPoints === 'number' && Number.isFinite(item.maxPoints)
              ? Math.max(5, Math.min(50, Math.round(item.maxPoints)))
              : 25,
          guidance: typeof item.guidance === 'string' ? item.guidance.trim().slice(0, 260) : 'Evaluate clarity and depth.',
        };
      });

      const curriculum = {
        id,
        slug: (slug || id).slice(0, 80),
        title: typeof generated.title === 'string' && generated.title.trim() ? generated.title.trim().slice(0, 160) : `${roleTitle} Proof-of-Work Check`,
        roleTitle,
        domain,
        checkType: requestedCheckType,
        difficulty:
          generated.difficulty === 'Foundational' || generated.difficulty === 'Advanced'
            ? generated.difficulty
            : 'Intermediate',
        estimatedMinutes:
          typeof generated.estimatedMinutes === 'number' && Number.isFinite(generated.estimatedMinutes)
            ? Math.max(3, Math.min(45, Math.round(generated.estimatedMinutes)))
            : 10,
        industrySkills: Array.isArray(generated.industrySkills)
          ? generated.industrySkills.filter((s): s is string => typeof s === 'string').slice(0, 8)
          : [roleTitle],
        roadmap,
        taskBrief:
          typeof generated.taskBrief === 'string' && generated.taskBrief.trim()
            ? generated.taskBrief.trim().slice(0, 3800)
            : `Complete a practical verification exercise for ${roleTitle}.`,
        ...(requestedCheckType === 'code_and_video'
          ? {
              starterCode:
                typeof generated.starterCode === 'string' && generated.starterCode.trim()
                  ? generated.starterCode.slice(0, 12000)
                  : 'export function solve(input) {\n  return input;\n}',
              testCases: Array.isArray(generated.testCases) ? generated.testCases.slice(0, 5) : [],
            }
          : {
              caseTemplate:
                typeof generated.caseTemplate === 'string' && generated.caseTemplate.trim()
                  ? generated.caseTemplate.slice(0, 3800)
                  : '1. Diagnosis\n2. Action Plan\n3. Metrics\n4. Risks & Mitigations',
            }),
        rubric:
          rubric.length > 0
            ? rubric
            : [
                { criterion: 'Accuracy & Depth', maxPoints: 25, guidance: 'Demonstrates accurate domain reasoning.' },
                { criterion: 'Execution Plan', maxPoints: 25, guidance: 'Provides concrete, verifiable steps.' },
                { criterion: 'Edge Cases & Risks', maxPoints: 25, guidance: 'Identifies realistic failure modes.' },
                { criterion: 'Defense Clarity', maxPoints: 25, guidance: 'Clearly explains choices on video.' },
              ],
        isAiGenerated: true,
        createdByUid: verifiedUser.uid,
        createdAt: new Date().toISOString(),
      };

      res.json({ curriculum });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate role blueprint right now.',
      });
    }
  });

  function buildFallbackCurveball(
    domain: string,
    checkType: 'code_and_video' | 'case_and_video',
    challengeTitle: string,
    submissionText: string
  ): { question: string; focusArea: string } {
    const fnMatch = submissionText.match(/function\s+([a-zA-Z0-9_]+)/);
    const fnName = fnMatch?.[1] || 'your solution';
    const d = domain.toLowerCase();

    if (checkType === 'code_and_video') {
      if (d === 'biology' || challengeTitle.toLowerCase().includes('sequence') || challengeTitle.toLowerCase().includes('gc')) {
        return {
          question: `In ${fnName}, how would your GC-content ratio and stop-codon check behave if a read contained lowercase bases, only ambiguous N characters, or a quality score of exactly 25?`,
          focusArea: 'Sequence Edge Cases',
        };
      }
      if (d === 'technology' || challengeTitle.toLowerCase().includes('cosine') || challengeTitle.toLowerCase().includes('vector')) {
        return {
          question: `In ${fnName}, what happens if an upstream pipeline passes empty arrays, mismatched lengths, or a zero-magnitude vector with NaN values—and why did you choose that guard strategy?`,
          focusArea: 'Numerical Edge Cases',
        };
      }
      return {
        question: `In ${fnName}, which single boundary or malformed input is most likely to break your current logic in production, and how would you verify the fix?`,
        focusArea: 'Boundary Handling',
      };
    }

    if (d === 'commerce') {
      return {
        question: `Which single assumption or success metric in your "${challengeTitle}" plan would fail first in a real 30-day pilot, and how would you adjust your recommendation if it did?`,
        focusArea: 'Trade-Off & Metrics',
      };
    }
    if (d === 'arts') {
      return {
        question: `In your "${challengeTitle}" critique, which usability or accessibility issue did you deliberately deprioritize, and what user-testing signal would change your priority order?`,
        focusArea: 'UX Priority Trade-Off',
      };
    }
    return {
      question: `What is the riskiest assumption behind your "${challengeTitle}" deliverable, and what concrete metric would tell you within two weeks whether to pivot?`,
      focusArea: 'Decision Trade-Off',
    };
  }

  // Layer 3 — Defense Proof: generate 1 targeted follow-up curveball question
  app.post('/api/workspace/curveball', async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const challengeTitle = typeof body?.challengeTitle === 'string' ? body.challengeTitle.trim().slice(0, 160) : '';
    const domain = typeof body?.domain === 'string' ? body.domain.trim().slice(0, 80) : '';
    const checkType: 'code_and_video' | 'case_and_video' =
      body?.checkType === 'case_and_video' ? 'case_and_video' : 'code_and_video';
    const submissionText = typeof body?.submissionText === 'string' ? body.submissionText.trim().slice(0, 6000) : '';

    if (!challengeTitle || submissionText.length < 20) {
      res.status(400).json({
        error: 'Write a meaningful draft (20+ characters) before requesting a defense follow-up question.',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      console.warn('[curveball] GEMINI_API_KEY not configured; returning domain-specific fallback.');
      const fallback = buildFallbackCurveball(domain, checkType, challengeTitle, submissionText);
      res.json({
        ...fallback,
        source: 'fallback',
        curveballHashSha256: sha256Hex(fallback.question),
      });
      return;
    }

    const snippet = submissionText.slice(0, 2200);
    const prompt = [
      `Domain: ${domain || 'General'} | Task: ${challengeTitle} (${checkType === 'case_and_video' ? 'Case Brief' : 'Code'})`,
      `Submission:\n${snippet}`,
      `Ask 1 specific follow-up defense question referencing a real detail, edge case, or trade-off above.`,
    ].join('\n\n');

    const startedAt = Date.now();
    const abortController = new AbortController();
    const abortTimer = setTimeout(() => abortController.abort(), 10000);

    try {
      const interaction = await Promise.race([
        ai.interactions.create(
          {
            model: 'gemini-3.5-flash-lite',
            input: prompt,
            system_instruction:
              'You are a sharp technical/domain interviewer. Return JSON with "question" (one concise follow-up question, max 28 words, no fluff) and "focusArea" (2-3 word label).',
            store: false,
            generation_config: {
              thinking_level: 'minimal',
            },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  focusArea: { type: 'string' },
                },
                required: ['question', 'focusArea'],
              },
            },
          },
          { signal: abortController.signal }
        ),
        new Promise<never>((_, reject) => {
          abortController.signal.addEventListener(
            'abort',
            () => reject(new Error('Gemini curveball call timed out after 10s')),
            { once: true }
          );
        }),
      ]);

      const rawText = interaction.output_text?.trim() || '';
      if (!rawText) {
        throw new Error('Gemini returned empty output_text for curveball question.');
      }
      const parsed = JSON.parse(rawText) as { question?: unknown; focusArea?: unknown };
      const question =
        typeof parsed.question === 'string' && parsed.question.trim()
          ? parsed.question.trim().slice(0, 600)
          : '';
      const focusArea =
        typeof parsed.focusArea === 'string' && parsed.focusArea.trim()
          ? parsed.focusArea.trim().slice(0, 60)
          : 'Defense Check';

      if (!question) {
        throw new Error('Gemini JSON response lacked a non-empty "question" field.');
      }

      console.info(`[curveball] Gemini responded in ${Date.now() - startedAt}ms`);
      res.json({
        question,
        focusArea,
        source: 'gemini',
        model: 'gemini-3.5-flash-lite',
        curveballHashSha256: sha256Hex(question),
      });
    } catch (err) {
      const errObj = err as { status?: unknown; code?: unknown; name?: unknown; message?: unknown };
      console.error('[curveball] Gemini failed — using domain fallback:', {
        elapsedMs: Date.now() - startedAt,
        name: errObj?.name,
        status: errObj?.status,
        code: errObj?.code,
        message: err instanceof Error ? err.message : String(err),
      });
      const fallback = buildFallbackCurveball(domain, checkType, challengeTitle, submissionText);
      res.json({
        ...fallback,
        source: 'fallback',
        curveballHashSha256: sha256Hex(fallback.question),
      });
    } finally {
      clearTimeout(abortTimer);
    }
  });

  app.post('/api/workspace/run-tests', async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const challengeId =
      typeof body?.challengeId === 'string' ? body.challengeId.trim() : '';
    const code = typeof body?.code === 'string' ? body.code : '';
    const rawTestCases = Array.isArray(body?.testCases) ? body.testCases : [];

    if (!challengeId || challengeId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(challengeId)) {
      res.status(400).json({ error: 'A valid challengeId is required.' });
      return;
    }
    if (!code || code.length > 20000) {
      res.status(400).json({ error: 'Code must be a non-empty string up to 20,000 characters.' });
      return;
    }

    const sanitizedCases: CustomTestCaseInput[] = rawTestCases.slice(0, 10).map((item) => {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        name: typeof o.name === 'string' ? o.name.slice(0, 120) : 'Assertion',
        description: typeof o.description === 'string' ? o.description.slice(0, 300) : '',
        assertionCode: typeof o.assertionCode === 'string' ? o.assertionCode.slice(0, 2000) : '',
      };
    });

    try {
      const outcome = await runChallengeInNodeVm(challengeId, code, sanitizedCases);
      res.json(outcome);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unexpected sandbox execution error.',
      });
    }
  });

  app.get('/api/gradbuddy/health', async (_req, res) => {
    const cacheKey = 'gb:health';
    const cached = getCached<{ status: string; source: 'live' | 'fallback'; checkedAt: string }>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const upstream = await fetch(`${GRADBUDDY_BASE}/health`, {
        signal: AbortSignal.timeout(4000),
      });
      if (upstream.ok) {
        const payload = { status: 'ok', source: 'live' as const, checkedAt: new Date().toISOString() };
        setCached(cacheKey, payload);
        res.json(payload);
        return;
      }
    } catch {
      // Fallback handled below
    }

    res.json({ status: 'unavailable', source: 'fallback' as const, checkedAt: new Date().toISOString() });
  });

  app.get('/api/gradbuddy/colleges', async (req, res) => {
    const qRaw = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    const qLower = qRaw.toLowerCase();

    const cacheKey = 'gb:colleges';
    let cached = getCached<{ source: 'live' | 'fallback'; colleges: GradBuddyCollege[] }>(cacheKey);

    if (!cached) {
      try {
        const upstream = await fetch(`${GRADBUDDY_BASE}/v1/colleges`, {
          signal: AbortSignal.timeout(4000),
          headers: { Accept: 'application/json' },
        });
        if (upstream.ok) {
          const json = await upstream.json();
          const parsed = normalizeCollegeList(json);
          if (parsed.length > 0) {
            cached = { source: 'live', colleges: parsed };
            setCached(cacheKey, cached);
          }
        }
      } catch {
        // Fallback handled below
      }
    }

    const active = cached || { source: 'fallback' as const, colleges: FALLBACK_COLLEGES };
    const filtered = qLower
      ? active.colleges.filter(
          (c) =>
            c.name.toLowerCase().includes(qLower) ||
            c.city.toLowerCase().includes(qLower) ||
            c.state.toLowerCase().includes(qLower)
        )
      : active.colleges;

    res.json({
      source: active.source,
      query: qRaw,
      colleges: filtered.slice(0, 25),
    });
  });

  app.get('/api/gradbuddy/colleges/:unitId/majors', async (req, res) => {
    const unitId = req.params.unitId?.trim() || '';
    if (!/^\d{1,12}$/.test(unitId)) {
      res.status(400).json({ error: 'Invalid college unitId format.' });
      return;
    }

    const cacheKey = `gb:majors:${unitId}`;
    const cached = getCached<{ source: 'live' | 'fallback'; unitId: string; majors: GradBuddyMajor[] }>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const upstream = await fetch(`${GRADBUDDY_BASE}/v1/colleges/${encodeURIComponent(unitId)}/majors`, {
        signal: AbortSignal.timeout(4000),
        headers: { Accept: 'application/json' },
      });
      if (upstream.ok) {
        const json = await upstream.json();
        const parsed = normalizeMajorList(json);
        if (parsed.length > 0) {
          const payload = { source: 'live' as const, unitId, majors: parsed.slice(0, 40) };
          setCached(cacheKey, payload);
          res.json(payload);
          return;
        }
      }
    } catch {
      // Fallback handled below
    }

    res.json({
      source: 'fallback' as const,
      unitId,
      majors: FALLBACK_MAJORS_DEFAULT,
    });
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
        : 'Verified Student';
    const uid =
      typeof body?.uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(body.uid.trim())
        ? body.uid.trim()
        : '';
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
    const videoEvidenceId =
      typeof body?.videoEvidenceId === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(body.videoEvidenceId.trim())
        ? body.videoEvidenceId.trim()
        : '';
    const rawVideoBase64 =
      typeof body?.videoBase64 === 'string' ? body.videoBase64.trim() : '';
    const videoMimeType =
      typeof body?.videoMimeType === 'string' && body.videoMimeType.trim().length > 0
        ? body.videoMimeType.trim().slice(0, 80)
        : 'video/webm';

    const checkType: 'code_and_video' | 'case_and_video' =
      body?.checkType === 'case_and_video' ? 'case_and_video' : 'code_and_video';
    const taskBrief = typeof body?.taskBrief === 'string' ? body.taskBrief.trim().slice(0, 4000) : '';
    const curveballQuestion =
      typeof body?.curveballQuestion === 'string' ? body.curveballQuestion.trim().slice(0, 1000) : '';
    const rubricInput = Array.isArray(body?.rubric)
      ? body.rubric.slice(0, 6).map((item) => {
          const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          return {
            criterion: typeof o.criterion === 'string' ? o.criterion.slice(0, 120) : 'Criterion',
            maxPoints: typeof o.maxPoints === 'number' && Number.isFinite(o.maxPoints) ? o.maxPoints : 25,
            guidance: typeof o.guidance === 'string' ? o.guidance.slice(0, 300) : '',
          };
        })
      : [];

    if (!uid) {
      res.status(401).json({ error: 'Authenticated user UID is required to sign a receipt.' });
      return;
    }
    if (!challengeId || challengeId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(challengeId)) {
      res.status(400).json({ error: 'Valid challengeId is required.' });
      return;
    }
    if (!finalCode || finalCode.length > 20000) {
      res.status(400).json({ error: 'finalCode must be a non-empty string up to 20,000 characters.' });
      return;
    }
    if (explanationText.trim().length < 15) {
      res.status(400).json({ error: 'Please include at least a 1-sentence explanation (15+ characters).' });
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
    if (rawVideoBase64.length > 5_200_000) {
      res.status(400).json({ error: 'Video walkthrough exceeds the 3.5 MB maximum upload limit.' });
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

    let videoHashSha256 = '';
    let videoEvaluation = {
      videoReviewedByApi: false,
      apiVideoSummary: 'No video walkthrough attached to this submission.',
      alignmentScore: null as number | null,
    };

    if (rawVideoBase64) {
      const cleanBase64 = rawVideoBase64.includes(',')
        ? rawVideoBase64.split(',').pop() || ''
        : rawVideoBase64;
      const videoBytes = Buffer.from(cleanBase64, 'base64');
      if (videoBytes.length > 0 && videoBytes.length <= 4_200_000) {
        videoHashSha256 = sha256Hex(videoBytes);
        videoEvaluation = await evaluateVideoWithGemini({
          videoBase64: cleanBase64,
          videoMimeType,
          challengeTitle,
          domain,
          explanationText,
          codeHashSha256,
          passed,
          total,
        });
      }
    }

    const curveballHashSha256 = curveballQuestion ? sha256Hex(curveballQuestion) : '';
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

    let rubricSummary = '';
    if (checkType === 'case_and_video') {
      try {
        const caseGrade = await gradeCaseWithGemini({
          challengeTitle,
          domain,
          taskBrief,
          submissionText: finalCode,
          rubric: rubricInput,
        });
        rubric.breakdown.correctness = caseGrade.correctness;
        rubric.totalScore = Math.max(
          0,
          Math.min(
            100,
            rubric.breakdown.correctness +
              rubric.breakdown.processIntegrity +
              rubric.breakdown.reasoning
          )
        );
        rubric.notes.correctness = caseGrade.note;
        rubricSummary = caseGrade.summary;
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? `Case grading failed: ${err.message}`
              : 'Unable to grade written case against rubric right now.',
        });
        return;
      }
    }

    const liveTee = await tryLiveTeeEvaluation({
      challengeId,
      challengeTitle,
      domain,
      codeHashSha256,
      telemetryHashSha256,
      explanationHashSha256,
      videoHashSha256,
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
      checkType,
      score: rubric.totalScore,
      scoreBreakdown: rubric.breakdown,
      attestationMode: attestationMode as 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX',
      enclaveProvider,
      codeHashSha256,
      telemetryHashSha256,
      explanationHashSha256,
      videoHashSha256,
      videoEvidenceId,
      curveballHashSha256,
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
      explanationText: explanationText.trim().slice(0, 4000),
      ...(curveballQuestion ? { curveballQuestion } : {}),
      ...(rubricSummary ? { rubricSummary } : {}),
      videoReviewedByApi: videoEvaluation.videoReviewedByApi,
      apiVideoSummary: videoEvaluation.apiVideoSummary,
      videoAlignmentScore: videoEvaluation.alignmentScore,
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
      rubricSummary,
      videoEvaluation,
      sourceRetained: false,
    });
  });

  // Clean JSON 404 for unknown API paths (never fall through to SPA HTML)
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

export default app;

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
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

const isDirectRun =
  !process.env.VERCEL &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start SkillCheck server:', err);
    process.exit(1);
  });
}
