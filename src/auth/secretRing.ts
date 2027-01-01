import {
  hmac,
  parseSecretRing as parseKeys,
  type HmacSigner,
  type SecretRing,
  type SecretInput,
} from "@dva-sdk/adapters/web";

export type { SecretRing, SecretInput };

export function parseSecretRing(input: SecretInput): SecretRing | null {
  return parseKeys(input) ?? null;
}

/**
 * Create a DVA Web Crypto HMAC-SHA256 signer backed by a secret key ring.
 * Signing always uses the first secret; verification accepts any secret in the ring.
 */
export function createHmacKeyRing(input: SecretInput): HmacSigner | null {
  const ring = parseSecretRing(input);
  if (!ring) {
    return null;
  }
  return hmac(ring);
}
