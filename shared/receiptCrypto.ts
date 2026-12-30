export interface CanonicalScoreBreakdown {
  correctness: number;
  processIntegrity: number;
  reasoning: number;
}

export interface CanonicalReceiptCore {
  serialNumber: string;
  studentName: string;
  challengeId: string;
  challengeTitle: string;
  domain: string;
  score: number;
  scoreBreakdown: CanonicalScoreBreakdown;
  attestationMode: 'SERVER_SIGNED' | 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX';
  enclaveProvider: string;
  codeHashSha256: string;
  telemetryHashSha256: string;
  explanationHashSha256: string;
  videoHashSha256?: string;
  videoEvidenceId?: string;
  curveballHashSha256?: string;
  checkType?: 'code_and_video' | 'case_and_video';
  testExecutionMode?: 'SELF_RUN_UNVERIFIED' | 'RUBRIC_GRADED';
  issuedAt: string;
}

export interface ReceiptVerificationSteps {
  structureValid: boolean;
  structureDetail: string;
  canonicalReconstructed: boolean;
  canonicalPayload: string;
  signatureValid: boolean;
  signatureDetail: string;
  attestationMode: string;
  overallValid: boolean;
}

/**
 * Deterministic canonical JSON payload with strictly ordered keys.
 * Shared identically by the Node.js signing adapter and the browser WebCrypto verifier.
 * Optional fields (videoHashSha256, videoEvidenceId, curveballHashSha256, checkType)
 * are included only when present so previously issued receipts remain verifiable.
 */
export function buildCanonicalReceiptPayload(core: CanonicalReceiptCore): string {
  const payload: Record<string, unknown> = {
    serialNumber: core.serialNumber,
    studentName: core.studentName,
    challengeId: core.challengeId,
    challengeTitle: core.challengeTitle,
    domain: core.domain,
    score: core.score,
    scoreBreakdown: {
      correctness: core.scoreBreakdown.correctness,
      processIntegrity: core.scoreBreakdown.processIntegrity,
      reasoning: core.scoreBreakdown.reasoning,
    },
    attestationMode: core.attestationMode,
    enclaveProvider: core.enclaveProvider,
    codeHashSha256: core.codeHashSha256,
    telemetryHashSha256: core.telemetryHashSha256,
    explanationHashSha256: core.explanationHashSha256,
  };

  if (typeof core.videoHashSha256 === 'string' && core.videoHashSha256.length > 0) {
    payload.videoHashSha256 = core.videoHashSha256;
  }
  if (typeof core.videoEvidenceId === 'string' && core.videoEvidenceId.length > 0) {
    payload.videoEvidenceId = core.videoEvidenceId;
  }
  if (typeof core.curveballHashSha256 === 'string' && core.curveballHashSha256.length > 0) {
    payload.curveballHashSha256 = core.curveballHashSha256;
  }
  if (core.checkType === 'code_and_video' || core.checkType === 'case_and_video') {
    payload.checkType = core.checkType;
  }
  if (
    core.testExecutionMode === 'SELF_RUN_UNVERIFIED' ||
    core.testExecutionMode === 'RUBRIC_GRADED'
  ) {
    payload.testExecutionMode = core.testExecutionMode;
  }

  payload.issuedAt = core.issuedAt;
  return JSON.stringify(payload);
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[a-f0-9]+$/.test(clean)) {
    throw new Error('Signature hex string is malformed.');
  }
  const buffer = new ArrayBuffer(clean.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return bytes;
}

function pemSpkiToDer(pem: string): ArrayBuffer {
  const stripped = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  if (!stripped) {
    throw new Error('Public key PEM is empty or malformed.');
  }
  const binary = atob(stripped);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return buffer;
}

export function validateReceiptStructure(
  input: Partial<CanonicalReceiptCore> & {
    attestationQuote?: string;
    signatureHex?: string;
    publicKeyPem?: string;
  }
): { valid: boolean; detail: string } {
  const missing: string[] = [];
  if (!input.serialNumber) missing.push('serialNumber');
  if (!input.studentName) missing.push('studentName');
  if (!input.challengeTitle) missing.push('challengeTitle');
  if (!input.domain) missing.push('domain');
  if (typeof input.score !== 'number') missing.push('score');
  if (!input.scoreBreakdown) missing.push('scoreBreakdown');
  if (!input.attestationMode) missing.push('attestationMode');
  if (!input.enclaveProvider) missing.push('enclaveProvider');
  if (!isSha256Hex(input.codeHashSha256)) missing.push('codeHashSha256 (64-char hex)');
  if (!isSha256Hex(input.telemetryHashSha256)) missing.push('telemetryHashSha256 (64-char hex)');
  if (input.explanationHashSha256 && !isSha256Hex(input.explanationHashSha256)) {
    missing.push('explanationHashSha256 (64-char hex)');
  }
  if (input.videoHashSha256 && !isSha256Hex(input.videoHashSha256)) {
    missing.push('videoHashSha256 (64-char hex)');
  }
  if (input.curveballHashSha256 && !isSha256Hex(input.curveballHashSha256)) {
    missing.push('curveballHashSha256 (64-char hex)');
  }
  if (!input.issuedAt) missing.push('issuedAt');
  if (!input.signatureHex || !/^[a-f0-9]+$/i.test(input.signatureHex)) {
    missing.push('signatureHex');
  }

  if (missing.length > 0) {
    return {
      valid: false,
      detail: `Missing or malformed fields: ${missing.join(', ')}.`,
    };
  }
  return {
    valid: true,
    detail: input.videoHashSha256
      ? input.curveballHashSha256
        ? 'All required metadata fields and SHA-256 commitments (including video and curveball defense proof) present.'
        : 'All required metadata fields and SHA-256 commitments (including video proof) present.'
      : 'All required metadata fields and SHA-256 commitments present.',
  };
}

export async function verifyReceiptWithWebCrypto(
  input: Partial<CanonicalReceiptCore> & {
    attestationQuote?: string;
    signatureHex?: string;
    publicKeyPem?: string;
  },
  pinnedPublicKeyPem?: string | null
): Promise<ReceiptVerificationSteps> {
  const structure = validateReceiptStructure(input);
  if (!structure.valid) {
    return {
      structureValid: false,
      structureDetail: structure.detail,
      canonicalReconstructed: false,
      canonicalPayload: '',
      signatureValid: false,
      signatureDetail: 'Skipped signature verification because structure check failed.',
      attestationMode: input.attestationMode || 'UNKNOWN',
      overallValid: false,
    };
  }

  let canonicalPayload = '';
  try {
    canonicalPayload = buildCanonicalReceiptPayload({
      serialNumber: input.serialNumber!,
      studentName: input.studentName!,
      challengeId: input.challengeId || '',
      challengeTitle: input.challengeTitle!,
      domain: input.domain!,
      score: input.score!,
      scoreBreakdown: {
        correctness: input.scoreBreakdown!.correctness,
        processIntegrity: input.scoreBreakdown!.processIntegrity,
        reasoning: input.scoreBreakdown!.reasoning,
      },
      attestationMode: input.attestationMode!,
      enclaveProvider: input.enclaveProvider!,
      codeHashSha256: input.codeHashSha256!,
      telemetryHashSha256: input.telemetryHashSha256!,
      explanationHashSha256: input.explanationHashSha256 || '',
      videoHashSha256: input.videoHashSha256,
      videoEvidenceId: input.videoEvidenceId,
      curveballHashSha256: input.curveballHashSha256,
      checkType: input.checkType,
      testExecutionMode: input.testExecutionMode,
      issuedAt: input.issuedAt!,
    });
  } catch (err) {
    return {
      structureValid: true,
      structureDetail: structure.detail,
      canonicalReconstructed: false,
      canonicalPayload: '',
      signatureValid: false,
      signatureDetail: err instanceof Error ? err.message : 'Unable to reconstruct canonical payload.',
      attestationMode: input.attestationMode || 'UNKNOWN',
      overallValid: false,
    };
  }

  // Strictly verify against the pinned public key — never trust publicKeyPem inside the receipt JSON.
  const trustedPem = typeof pinnedPublicKeyPem === 'string' ? pinnedPublicKeyPem.trim() : '';
  if (!trustedPem || !trustedPem.includes('BEGIN PUBLIC KEY')) {
    return {
      structureValid: true,
      structureDetail: structure.detail,
      canonicalReconstructed: true,
      canonicalPayload,
      signatureValid: false,
      signatureDetail:
        'Pinned verification public key (VITE_SIGNING_PUBLIC_KEY_B64) is not configured. Signatures cannot be verified against an embedded key.',
      attestationMode: input.attestationMode || 'UNKNOWN',
      overallValid: false,
    };
  }

  try {
    const derKey = pemSpkiToDer(trustedPem);
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      'spki',
      derKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );

    const signatureBytes = hexToBytes(input.signatureHex!);
    const payloadBytes = new TextEncoder().encode(canonicalPayload);

    const signatureValid = await globalThis.crypto.subtle.verify(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      cryptoKey,
      signatureBytes,
      payloadBytes
    );

    return {
      structureValid: true,
      structureDetail: structure.detail,
      canonicalReconstructed: true,
      canonicalPayload,
      signatureValid,
      signatureDetail: signatureValid
        ? 'ECDSA P-256 (SHA-256, IEEE P1363) signature matches the pinned server public key byte-for-byte.'
        : 'Signature mismatch: payload was altered after signing or was not signed by the pinned server key.',
      attestationMode: input.attestationMode!,
      overallValid: signatureValid,
    };
  } catch (err) {
    return {
      structureValid: true,
      structureDetail: structure.detail,
      canonicalReconstructed: true,
      canonicalPayload,
      signatureValid: false,
      signatureDetail:
        err instanceof Error ? `WebCrypto verification error: ${err.message}` : 'Verification failed.',
      attestationMode: input.attestationMode || 'UNKNOWN',
      overallValid: false,
    };
  }
}
