import { normalizePathname } from "../rest/normalizePathname.js";
import { getPreviewParams } from "./getPreviewParams.js";
import { verifyPreviewToken } from "./verifyPreviewToken.js";
export function previewFields(url, post) {
    const read = (key, numeric = false) => {
        const value = post?.fields[key];
        return typeof value === "string" || (numeric && typeof value === "number")
            ? String(value)
            : url.searchParams.get(key);
    };
    return {
        pathname: read("pathname"),
        postId: read("postId", true),
        revisionId: read("revisionId", true),
        postType: read("postType"),
    };
}
/** Both the REST route and DVA exchange enforce the PHP token's post and path. */
export async function resolveWordPressPreview(token, fields, ring, now) {
    const verification = await verifyPreviewToken(token, ring, { now });
    if (!verification.valid) {
        return { ok: false, status: 401, error: "Unauthorized." };
    }
    const pathname = normalizePathname(fields.pathname ?? verification.payload.pathname);
    if (!pathname ||
        pathname !== normalizePathname(verification.payload.pathname)) {
        return { ok: false, status: 400, error: "Invalid preview pathname." };
    }
    const params = getPreviewParams(fields.revisionId ?? "", fields.postId ?? "", fields.postType ?? "");
    if ("error" in params) {
        return { ok: false, status: 400, error: params.error };
    }
    if (verification.payload.previewKey !== `post-${params.postId}`) {
        return {
            ok: false,
            status: 401,
            error: "Preview token does not match the requested post.",
        };
    }
    return {
        ok: true,
        pathname,
        data: params,
        expiresAt: verification.payload.exp * 1000,
    };
}
