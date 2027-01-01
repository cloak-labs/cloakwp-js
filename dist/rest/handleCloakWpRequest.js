import { privateHeaders, hmac, previewTokens, readBearerToken, readPreviewPost, } from "@dva-sdk/adapters/web";
import { parseSecretRing } from "../auth/secretRing.js";
import { decodePreviewGrant } from "../preview/session.js";
import { previewFields, resolveWordPressPreview, } from "../preview/wordpress.js";
import { handleRevalidationRequest, } from "../revalidation/request.js";
import { handleSessionRequest, } from "./handleSessionRequest.js";
import { normalizePathname } from "./normalizePathname.js";
function json(data, status = 200, extraHeaders) {
    const headers = new Headers(privateHeaders);
    if (extraHeaders) {
        new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
    }
    return Response.json(data, { status, headers });
}
async function authorizePreviewFields(fields, secret, now) {
    if (!fields.token) {
        return { ok: false, status: 401, error: "Unauthorized." };
    }
    const ring = parseSecretRing(secret);
    if (!ring) {
        return { ok: false, status: 401, error: "Unauthorized." };
    }
    // First try native DVA PreviewGrant tokens (`dva-preview-v1`).
    const dvaGrant = await previewTokens(hmac(ring)).open(fields.token);
    if (dvaGrant &&
        Number.isSafeInteger(dvaGrant.expiresAt) &&
        dvaGrant.expiresAt > now) {
        const decoded = decodePreviewGrant(dvaGrant);
        if (decoded) {
            if (fields.pathname &&
                normalizePathname(fields.pathname) !== decoded.pathname) {
                return { ok: false, status: 400, error: "Invalid preview pathname." };
            }
            return { ok: true, pathname: decoded.pathname, data: decoded.data };
        }
    }
    return resolveWordPressPreview(fields.token, fields, ring, now);
}
export async function handleCloakWpRequest(request, options) {
    const route = options.route[0];
    const url = new URL(request.url);
    const now = options.now ?? Date.now();
    switch (route) {
        case "revalidate":
            return handleRevalidationRequest(request, {
                ...options,
                secret: options.revalidationSecret ?? options.secret,
            });
        case "preview": {
            const previewSecret = options.previewSecret ?? options.secret;
            const allowQueryToken = options.allowQueryToken ?? true;
            if (request.method !== "POST" &&
                (request.method !== "GET" || !allowQueryToken)) {
                return json({
                    error: request.method === "GET"
                        ? "POST required for preview exchange."
                        : "Method not allowed.",
                }, 405, { Allow: allowQueryToken ? "POST, GET" : "POST" });
            }
            const post = request.method === "POST" ? await readPreviewPost(request) : undefined;
            if (post?.ok === false)
                return json({ error: "Invalid preview body." }, post.status);
            const token = post
                ? post.token
                : (readBearerToken(request) ?? url.searchParams.get("token"));
            const authorized = await authorizePreviewFields({ ...previewFields(url, post), token }, previewSecret, now);
            if (authorized.ok === false) {
                return json({ error: authorized.error }, authorized.status);
            }
            const { pathname, data } = authorized;
            await options.enablePreviewMode({ data, pathname, maxAge: 60 * 60 });
            const redirect = post?.isForm
                ? post.fields.redirect !== "false"
                : post?.fields.redirect === true;
            if (post && !redirect)
                return json({ ok: true, pathname, data });
            return new Response(null, {
                status: post ? 303 : 307,
                headers: { ...privateHeaders, Location: pathname },
            });
        }
        case "exit-preview": {
            let rawPathname = url.searchParams.get("pathname");
            if (!rawPathname && request.method === "POST") {
                const post = await readPreviewPost(request);
                if (post.ok === false)
                    return json({ error: "Invalid preview body." }, post.status);
                rawPathname = previewFields(url, post).pathname;
            }
            const pathname = normalizePathname(rawPathname);
            if (!pathname) {
                return json({ error: "Invalid preview pathname." }, 400);
            }
            await options.exitPreviewMode(pathname);
            if (request.method === "POST" &&
                (request.headers.get("content-type") ?? "").includes("application/json")) {
                return json({ ok: true, pathname });
            }
            return new Response(null, {
                status: request.method === "POST" ? 303 : 307,
                headers: {
                    ...privateHeaders,
                    Location: pathname,
                },
            });
        }
        case "auth": {
            if (!options.session) {
                return json({ error: "CloakWP session is not configured." }, 503);
            }
            const response = await handleSessionRequest(request, options.route, options.session);
            for (const [name, value] of Object.entries(privateHeaders))
                response.headers.set(name, value);
            return response;
        }
        default:
            return json({ error: "Not found." }, 404);
    }
}
