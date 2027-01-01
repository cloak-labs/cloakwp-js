import { hmac, parseSecretRing as parseKeys, } from "@dva-sdk/adapters/web";
export function parseSecretRing(input) {
    return parseKeys(input) ?? null;
}
/**
 * Create a DVA Web Crypto HMAC-SHA256 signer backed by a secret key ring.
 * Signing always uses the first secret; verification accepts any secret in the ring.
 */
export function createHmacKeyRing(input) {
    const ring = parseSecretRing(input);
    if (!ring) {
        return null;
    }
    return hmac(ring);
}
