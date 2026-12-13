import { hmacSignatures } from "@dva-sdk/adapters/web";
/**
 * Parse a single secret, comma-separated secret ring (`"active,previous"`),
 * or string array into a non-empty key ring `[active, ...previous]`.
 */
export function parseSecretRing(input) {
    if (!input) {
        return null;
    }
    const raw = typeof input === "string"
        ? input.split(",")
        : Array.isArray(input)
            ? input
            : [];
    const secrets = [];
    for (const entry of raw) {
        if (typeof entry !== "string")
            continue;
        const trimmed = entry.trim();
        if (trimmed.length > 0 && !secrets.includes(trimmed)) {
            secrets.push(trimmed);
        }
    }
    if (secrets.length === 0) {
        return null;
    }
    return secrets;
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
    return hmacSignatures(ring);
}
