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
  attestationMode: 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX';
  enclaveProvider: string;
  codeHashSha256: string;
  telemetryHashSha256: string;
  explanationHashSha256: string;
  issuedAt: string;
}

/**
 * Produces a deterministic, byte-identical JSON string with strictly ordered keys
 * shared by both the Node.js signing server and the browser WebCrypto verifier.
 * Zero-Leak invariant: finalCode and explanationText are NEVER included.
 */
export function buildCanonicalReceiptPayload(core: CanonicalReceiptCore): string {
  const ordered = {
    serialNumber: String(core.serialNumber),
    studentName: String(core.studentName),
    challengeId: String(core.challengeId),
    challengeTitle: String(core.challengeTitle),
    domain: String(core.domain),
    score: Number(core.score),
    scoreBreakdown: {
      correctness: Number(core.scoreBreakdown.correctness),
      processIntegrity: Number(core.scoreBreakdown.processIntegrity),
      reasoning: Number(core.scoreBreakdown.reasoning),
    },
    attestationMode: core.attestationMode,
    enclaveProvider: String(core.enclaveProvider),
    codeHashSha256: String(core.codeHashSha256).toLowerCase(),
    telemetryHashSha256: String(core.telemetryHashSha256).toLowerCase(),
    explanationHashSha256: String(core.explanationHashSha256).toLowerCase(),
    issuedAt: String(core.issuedAt),
  };

  return JSON.stringify(ordered);
}

export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[a-f0-9]+$/.test(clean)) {
    throw new Error('Invalid hexadecimal signature string.');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return bytes;
}

export function pemToSpkiBytes(pem: string): Uint8Array {
  const base64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  if (!base64) {
    throw new Error('Public key PEM is empty or malformed.');
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface ReceiptVerificationSteps {
  structureValid: boolean;
  structureDetail: string;
  canonicalReconstructed: boolean;
  canonicalPayload: string;
  signatureValid: boolean;
  signatureDetail: string;
  attestationMode: 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX' | 'UNKNOWN';
  overallValid: boolean;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

/**
 * Performs real zero-trust ECDSA P-256 SHA-256 verification using WebCrypto
 * (works natively in modern browsers and Node 20+ via globalThis.crypto.subtle).
 */
export async function verifyReceiptWithWebCrypto(
  receipt: Partial<CanonicalReceiptCore> & {
    signatureHex?: string;
    publicKeyPem?: string;
  }
): Promise<ReceiptVerificationSteps> {
  const hasCoreFields =
    typeof receipt.serialNumber === 'string' &&
    /^SC-\d{4}-\d{4,8}$/.test(receipt.serialNumber) &&
    typeof receipt.studentName === 'string' &&
    receipt.studentName.length > 0 &&
    typeof receipt.challengeId === 'string' &&
    receipt.challengeId.length > 0 &&
    typeof receipt.challengeTitle === 'string' &&
    receipt.challengeTitle.length > 0 &&
    typeof receipt.domain === 'string' &&
    receipt.domain.length > 0 &&
    typeof receipt.score === 'number' &&
    Number.isFinite(receipt.score) &&
    receipt.scoreBreakdown != null &&
    typeof receipt.scoreBreakdown.correctness === 'number' &&
    typeof receipt.scoreBreakdown.processIntegrity === 'number' &&
    typeof receipt.scoreBreakdown.reasoning === 'number' &&
    (receipt.attestationMode === 'INTEL_TDX_ENCLAVE' ||
      receipt.attestationMode === 'LOCAL_CRYPTO_SANDBOX') &&
    typeof receipt.enclaveProvider === 'string' &&
    receipt.enclaveProvider.length > 0 &&
    typeof receipt.issuedAt === 'string' &&
    receipt.issuedAt.length > 0;

  const hasHashes =
    isValidSha256Hex(receipt.codeHashSha256) &&
    isValidSha256Hex(receipt.telemetryHashSha256) &&
    isValidSha256Hex(receipt.explanationHashSha256);

  const hasCryptoEnvelope =
    typeof receipt.signatureHex === 'string' &&
    receipt.signatureHex.length >= 120 &&
    typeof receipt.publicKeyPem === 'string' &&
    receipt.publicKeyPem.includes('BEGIN PUBLIC KEY');

  const structureValid = Boolean(hasCoreFields && hasHashes && hasCryptoEnvelope);
  const structureDetail = !hasCoreFields
    ? 'Missing or invalid required receipt metadata fields.'
    : !hasHashes
      ? 'One or more SHA-256 commitments (code, telemetry, explanation) are invalid.'
      : !hasCryptoEnvelope
        ? 'Missing ECDSA P-256 signatureHex or SPKI publicKeyPem.'
        : 'All required metadata fields and three 64-hex SHA-256 commitments present.';

  const attestationMode =
    receipt.attestationMode === 'INTEL_TDX_ENCLAVE' ||
    receipt.attestationMode === 'LOCAL_CRYPTO_SANDBOX'
      ? receipt.attestationMode
      : 'UNKNOWN';

  if (!structureValid) {
    return {
      structureValid: false,
      structureDetail,
      canonicalReconstructed: false,
      canonicalPayload: '',
      signatureValid: false,
      signatureDetail: 'Skipped because receipt structure or commitments failed validation.',
      attestationMode,
      overallValid: false,
    };
  }

  let canonicalPayload = '';
  try {
    canonicalPayload = buildCanonicalReceiptPayload(receipt as CanonicalReceiptCore);
  } catch (err) {
    return {
      structureValid: true,
      structureDetail,
      canonicalReconstructed: false,
      canonicalPayload: '',
      signatureValid: false,
      signatureDetail:
        err instanceof Error ? err.message : 'Unable to reconstruct canonical payload.',
      attestationMode,
      overallValid: false,
    };
  }

  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      throw new Error('WebCrypto subtle API is unavailable in this environment.');
    }
    const spkiBytes = pemToSpkiBytes(receipt.publicKeyPem!);
    const sigBytes = hexToBytes(receipt.signatureHex!);
    const dataBytes = new TextEncoder().encode(canonicalPayload);

    const cryptoKey = await subtle.importKey(
      'spki',
      toArrayBuffer(spkiBytes),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );

    const valid = await subtle.verify(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      cryptoKey,
      toArrayBuffer(sigBytes),
      toArrayBuffer(dataBytes)
    );

    return {
      structureValid: true,
      structureDetail,
      canonicalReconstructed: true,
      canonicalPayload,
      signatureValid: valid,
      signatureDetail: valid
        ? 'ECDSA P-256 (SHA-256, IEEE P1363) signature matches the canonical payload byte-for-byte.'
        : 'Signature mismatch: payload bytes were altered after signing or public key does not match.',
      attestationMode,
      overallValid: valid,
    };
  } catch (err) {
    return {
      structureValid: true,
      structureDetail,
      canonicalReconstructed: true,
      canonicalPayload,
      signatureValid: false,
      signatureDetail:
        err instanceof Error ? err.message : 'Cryptographic verification failed.',
      attestationMode,
      overallValid: false,
    };
  }
}
