import { hmac, previewSessions, previewTokens } from "@dva-sdk/adapters/web";
import { base64UrlToBytes, bytesToBase64Url } from "../auth/crypto.js";
import { parseSecretRing } from "../auth/secretRing.js";
import { normalizePathname } from "../rest/normalizePathname.js";
import { getPreviewParams } from "./getPreviewParams.js";
import { previewFields, resolveWordPressPreview } from "./wordpress.js";
export const previewCookieName = "__cloakwp_preview";
export const legacyPreviewDataCookieName = "__cloakwp_preview_data";
const APP_PREVIEW_DOMAIN = "cloakwp:app-preview:v1:";
const DEFAULT_PREVIEW_SITE = "cloakwp";
const DEFAULT_PREVIEW_SOURCE = "wp";
export function encodePreviewGrantSubject(data) {
    return JSON.stringify({
        postId: data.postId,
        postType: data.postType,
        revisionId: data.revisionId,
    });
}
export function decodePreviewGrant(grant) {
    if (!grant)
        return undefined;
    const pathname = normalizePathname(grant.path);
    if (!pathname)
        return undefined;
    try {
        const parsed = JSON.parse(grant.subject);
        if (typeof parsed?.postId !== "string" ||
            typeof parsed?.postType !== "string" ||
            typeof parsed?.revisionId !== "string") {
            return undefined;
        }
        const params = getPreviewParams(parsed.revisionId, parsed.postId, parsed.postType);
        if ("error" in params)
            return undefined;
        return { pathname, data: params };
    }
    catch {
        return undefined;
    }
}
export async function sealPreviewSession(preview, secret, maxAge, now = Date.now()) {
    const ring = parseSecretRing(secret);
    if (!ring) {
        throw new TypeError("At least one non-empty preview signing secret is required.");
    }
    const signer = hmac(ring);
    const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ ...preview, expires: now + maxAge * 1000 })));
    const digest = await signer.sign(APP_PREVIEW_DOMAIN + payload);
    return `${payload}.${digest}`;
}
export async function openPreviewSession(value, secret, now = Date.now()) {
    if (!value || value.length > 4096)
        return;
    const ring = parseSecretRing(secret);
    if (!ring)
        return;
    const signer = hmac(ring);
    // First try the canonical CloakWP App Router cookie format (`cloakwp:app-preview:v1:`).
    const segments = value.split(".");
    if (segments.length === 2) {
        const [payload, digest] = segments;
        if (/^[\w-]+$/.test(payload) && /^[\w-]{43}$/.test(digest)) {
            if (await signer.verify(APP_PREVIEW_DOMAIN + payload, digest)) {
                const bytes = base64UrlToBytes(payload);
                if (bytes) {
                    try {
                        const { pathname, data, expires } = JSON.parse(new TextDecoder().decode(bytes));
                        if (typeof pathname === "string" &&
                            pathname.startsWith("/") &&
                            Number.isSafeInteger(expires) &&
                            expires > now &&
                            typeof data?.postId === "string" &&
                            typeof data?.postType === "string" &&
                            typeof data?.revisionId === "string") {
                            const params = getPreviewParams(data.revisionId, data.postId, data.postType);
                            if (!("error" in params))
                                return { pathname, data: params };
                        }
                    }
                    catch {
                        // Invalid session data never enables a privileged WordPress fetch.
                    }
                }
                return;
            }
        }
    }
    // Also accept DVA `previewSessions` sealed `PreviewGrant` cookies signed with the same key ring.
    const grant = await previewTokens(signer).open(value);
    if (grant && Number.isSafeInteger(grant.expiresAt) && grant.expiresAt > now) {
        return decodePreviewGrant(grant);
    }
}
/**
 * Create a DVA `previewSessions` manager wired to CloakWP's HMAC key ring and
 * WordPress preview token resolver (POST-to-HttpOnly-cookie exchange).
 */
export function createCloakWpPreviewSessions(options) {
    const ring = parseSecretRing(options.secret);
    if (!ring) {
        throw new TypeError("At least one non-empty preview signing secret is required.");
    }
    const site = options.site ?? DEFAULT_PREVIEW_SITE;
    const source = options.source ?? DEFAULT_PREVIEW_SOURCE;
    const now = options.now ?? Date.now;
    const keys = hmac(ring);
    const sessions = previewSessions({
        site,
        source,
        keys,
        cookieName: options.cookieName ?? previewCookieName,
        secure: options.secure,
        allowQueryToken: options.allowQueryToken ?? false,
        now,
        async resolveToken(rawToken, request, post) {
            const preview = await resolveWordPressPreview(rawToken, previewFields(new URL(request.url), post), ring, now());
            if (!preview.ok)
                return null;
            const { data: params, pathname, expiresAt } = preview;
            return {
                site,
                source,
                path: pathname,
                revision: params.revisionId || params.postId,
                subject: encodePreviewGrantSubject(params),
                expiresAt,
            };
        },
    });
    return {
        ...sessions,
        decodeGrant: decodePreviewGrant,
        async authorizePreview(request, path) {
            const normalized = normalizePathname(path);
            if (!normalized)
                return undefined;
            const grant = await sessions.authorize(request, { path: normalized });
            return decodePreviewGrant(grant);
        },
    };
}
