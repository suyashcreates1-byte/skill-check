/**
 * Decodes the pinned ECDSA P-256 SPKI public key from Vite env (Base64 -> PEM).
 * Receipt verification MUST use this pinned key instead of trusting any key embedded
 * inside an untrusted receipt JSON payload.
 */
export function getPinnedPublicKeyPem(): string | null {
  const rawB64 = import.meta.env.VITE_SIGNING_PUBLIC_KEY_B64;
  if (typeof rawB64 !== 'string' || !rawB64.trim()) {
    return null;
  }
  try {
    const cleaned = rawB64.trim().replace(/\s+/g, '');
    const decoded = atob(cleaned).trim();
    if (!decoded.includes('BEGIN PUBLIC KEY') || !decoded.includes('END PUBLIC KEY')) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}
