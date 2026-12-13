import { hmacSignatures } from "@dva-sdk/adapters/web";
import { base64UrlToBytes } from "../auth/crypto.js";
import { parseSecretRing } from "../auth/secretRing.js";
const textDecoder = new TextDecoder();
function isHttpOrigin(value) {
    if (typeof value !== "string" || value === "") {
        return false;
    }
    try {
        const url = new URL(value);
        return ((url.protocol === "https:" || url.protocol === "http:") &&
            url.origin === value);
    }
    catch {
        return false;
    }
}
function isPreviewTokenPayload(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }
    const payload = value;
    if (typeof payload.previewKey !== "string" ||
        payload.previewKey.length === 0 ||
        typeof payload.pathname !== "string" ||
        !payload.pathname.startsWith("/") ||
        !Number.isSafeInteger(payload.exp) ||
        payload.exp <= 0) {
        return false;
    }
    if (payload.wpOrigin !== undefined && !isHttpOrigin(payload.wpOrigin)) {
        return false;
    }
    return true;
}
export async function verifyPreviewToken(token, secret, { now = Date.now(), clockSkewSeconds = 30 } = {}) {
    if (!token) {
        return { valid: false, error: "missing-token" };
    }
    const ring = parseSecretRing(secret);
    if (!ring) {
        return { valid: false, error: "missing-secret" };
    }
    const segments = token.split(".");
    if (segments.length !== 2) {
        return { valid: false, error: "malformed-token" };
    }
    const [encodedPayload, encodedSignature] = segments;
    const payloadBytes = base64UrlToBytes(encodedPayload);
    const suppliedSignature = base64UrlToBytes(encodedSignature);
    if (!payloadBytes || !suppliedSignature || suppliedSignature.length !== 32) {
        return { valid: false, error: "malformed-token" };
    }
    const signer = hmacSignatures(ring);
    if (!(await signer.verify(encodedPayload, encodedSignature))) {
        return { valid: false, error: "invalid-signature" };
    }
    let payload;
    try {
        payload = JSON.parse(textDecoder.decode(payloadBytes));
    }
    catch {
        return { valid: false, error: "invalid-payload" };
    }
    if (!isPreviewTokenPayload(payload)) {
        return { valid: false, error: "invalid-payload" };
    }
    const nowSeconds = Math.floor(now / 1000);
    if (payload.exp + clockSkewSeconds < nowSeconds) {
        return { valid: false, error: "expired-token" };
    }
    return { valid: true, payload };
}
