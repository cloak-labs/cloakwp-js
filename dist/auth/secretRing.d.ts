import { type HmacSigner } from "@dva-sdk/adapters/web";
export type SecretRing = readonly [string, ...string[]];
export type SecretInput = string | readonly string[] | null | undefined;
/**
 * Parse a single secret, comma-separated secret ring (`"active,previous"`),
 * or string array into a non-empty key ring `[active, ...previous]`.
 */
export declare function parseSecretRing(input: SecretInput): SecretRing | null;
/**
 * Create a DVA Web Crypto HMAC-SHA256 signer backed by a secret key ring.
 * Signing always uses the first secret; verification accepts any secret in the ring.
 */
export declare function createHmacKeyRing(input: SecretInput): HmacSigner | null;
//# sourceMappingURL=secretRing.d.ts.map