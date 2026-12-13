import { privateHeaders, hmacSignatures, previewTokens } from "@dva-sdk/adapters/web";
import { parseSecretRing, type SecretInput } from "../auth/secretRing.js";
import { decodePreviewGrant } from "../preview/session.js";
import { verifyPreviewToken } from "../preview/verifyPreviewToken.js";
import { getPreviewParams } from "../preview/getPreviewParams.js";
import type { PreviewModeParams } from "../preview/types.js";
import {
  handleRevalidationRequest,
  type RevalidationRequestOptions,
} from "../revalidation/request.js";
import {
  handleSessionRequest,
  type CloakWpSessionOptions,
} from "./handleSessionRequest.js";
import { normalizePathname } from "./normalizePathname.js";

export type EnablePreviewInput = {
  data: PreviewModeParams;
  pathname: string;
  maxAge: number;
};

export type CloakWpRequestHandlerOptions = RevalidationRequestOptions & {
  route: readonly string[];
  /** Optional dedicated key ring for preview token verification (defaults to `secret`). */
  previewSecret?: SecretInput;
  /** Optional dedicated key ring for revalidation verification (defaults to `secret`). */
  revalidationSecret?: SecretInput;
  /**
   * Allow legacy WordPress PHP GET `?token=...` preview redirects.
   * Defaults to `true` during WP PHP plugin migration; set to `false` to require POST exchange.
   */
  allowQueryToken?: boolean;
  enablePreviewMode: (input: EnablePreviewInput) => void | Promise<void>;
  exitPreviewMode: (pathname: string) => void | Promise<void>;
  session?: CloakWpSessionOptions;
};

export type { CloakWpSessionOptions } from "./handleSessionRequest.js";

function json(
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(privateHeaders);
  if (extraHeaders) {
    new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
  }
  return Response.json(data, { status, headers });
}

type PreviewPayloadFields = {
  token: string | null;
  pathname: string | null;
  postId: string | null;
  revisionId: string | null;
  postType: string | null;
  redirect?: boolean;
};

function readBearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(auth.trim());
  return match ? match[1] : null;
}

async function parsePostPreviewFields(
  request: Request,
  url: URL,
): Promise<{ ok: true; fields: PreviewPayloadFields; isForm: boolean } | { ok: false; error: string }> {
  const fields: PreviewPayloadFields = {
    token: readBearerToken(request),
    pathname: url.searchParams.get("pathname"),
    postId: url.searchParams.get("postId"),
    revisionId: url.searchParams.get("revisionId"),
    postType: url.searchParams.get("postType"),
  };

  const contentType = request.headers.get("content-type") ?? "";
  const raw = await request.text();
  if (raw.length > 32768) {
    return { ok: false, error: "Preview request body too large." };
  }

  let isForm = false;
  if (contentType.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "Invalid preview JSON payload." };
      }
      if (!fields.token && typeof parsed.token === "string") {
        fields.token = parsed.token;
      }
      if (typeof parsed.pathname === "string") fields.pathname = parsed.pathname;
      if (typeof parsed.postId === "string" || typeof parsed.postId === "number") {
        fields.postId = String(parsed.postId);
      }
      if (
        typeof parsed.revisionId === "string" ||
        typeof parsed.revisionId === "number"
      ) {
        fields.revisionId = String(parsed.revisionId);
      }
      if (typeof parsed.postType === "string") fields.postType = parsed.postType;
      if (typeof parsed.redirect === "boolean") fields.redirect = parsed.redirect;
    } catch {
      return { ok: false, error: "Invalid preview JSON payload." };
    }
  } else if (contentType.includes("application/x-www-form-urlencoded")) {
    isForm = true;
    const form = new URLSearchParams(raw);
    if (!fields.token) fields.token = form.get("token");
    if (form.has("pathname")) fields.pathname = form.get("pathname");
    if (form.has("postId")) fields.postId = form.get("postId");
    if (form.has("revisionId")) fields.revisionId = form.get("revisionId");
    if (form.has("postType")) fields.postType = form.get("postType");
    if (form.has("redirect")) fields.redirect = form.get("redirect") !== "false";
  }

  return { ok: true, fields, isForm };
}

async function authorizePreviewFields(
  fields: PreviewPayloadFields,
  secret: SecretInput,
  now: number,
): Promise<
  | { ok: true; pathname: string; data: PreviewModeParams }
  | { ok: false; status: number; error: string }
> {
  if (!fields.token) {
    return { ok: false, status: 401, error: "Unauthorized." };
  }

  const ring = parseSecretRing(secret);
  if (!ring) {
    return { ok: false, status: 401, error: "Unauthorized." };
  }

  // First try native DVA PreviewGrant tokens (`dva-preview-v1`).
  const dvaGrant = await previewTokens(hmacSignatures(ring)).open(fields.token);
  if (dvaGrant && Number.isSafeInteger(dvaGrant.expiresAt) && dvaGrant.expiresAt > now) {
    const decoded = decodePreviewGrant(dvaGrant);
    if (decoded) {
      if (
        fields.pathname &&
        normalizePathname(fields.pathname) !== decoded.pathname
      ) {
        return { ok: false, status: 400, error: "Invalid preview pathname." };
      }
      return { ok: true, pathname: decoded.pathname, data: decoded.data };
    }
  }

  // Otherwise verify CloakWP PHP preview tokens with the full HMAC key ring.
  const verification = await verifyPreviewToken(fields.token, ring, { now });
  if (!verification.valid) {
    return { ok: false, status: 401, error: "Unauthorized." };
  }

  const pathname = normalizePathname(
    fields.pathname ?? verification.payload.pathname,
  );
  if (
    !pathname ||
    pathname !== normalizePathname(verification.payload.pathname)
  ) {
    return { ok: false, status: 400, error: "Invalid preview pathname." };
  }

  const params = getPreviewParams(
    fields.revisionId ?? "",
    fields.postId ?? "",
    fields.postType ?? "",
  );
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

  return { ok: true, pathname, data: params };
}

export async function handleCloakWpRequest(
  request: Request,
  options: CloakWpRequestHandlerOptions,
): Promise<Response> {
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

      if (request.method === "POST") {
        const parsed = await parsePostPreviewFields(request, url);
        if (parsed.ok === false) {
          return json({ error: parsed.error }, 400);
        }
        const authorized = await authorizePreviewFields(
          parsed.fields,
          previewSecret,
          now,
        );
        if (authorized.ok === false) {
          return json({ error: authorized.error }, authorized.status);
        }

        await options.enablePreviewMode({
          data: authorized.data,
          pathname: authorized.pathname,
          maxAge: 60 * 60,
        });

        const shouldRedirect =
          parsed.fields.redirect ?? parsed.isForm;
        if (shouldRedirect) {
          return new Response(null, {
            status: 303,
            headers: {
              ...privateHeaders,
              Location: authorized.pathname,
            },
          });
        }
        return json({
          ok: true,
          pathname: authorized.pathname,
          data: authorized.data,
        });
      }

      if (request.method !== "GET") {
        return json(
          { error: "Method not allowed." },
          405,
          { Allow: allowQueryToken ? "POST, GET" : "POST" },
        );
      }

      if (!allowQueryToken) {
        return json(
          { error: "POST required for preview exchange." },
          405,
          { Allow: "POST" },
        );
      }

      const authorized = await authorizePreviewFields(
        {
          token: readBearerToken(request) ?? url.searchParams.get("token"),
          pathname: url.searchParams.get("pathname"),
          postId: url.searchParams.get("postId"),
          revisionId: url.searchParams.get("revisionId"),
          postType: url.searchParams.get("postType"),
        },
        previewSecret,
        now,
      );
      if (authorized.ok === false) {
        return json({ error: authorized.error }, authorized.status);
      }

      await options.enablePreviewMode({
        data: authorized.data,
        pathname: authorized.pathname,
        maxAge: 60 * 60,
      });
      return new Response(null, {
        status: 307,
        headers: {
          ...privateHeaders,
          Location: authorized.pathname,
        },
      });
    }

    case "exit-preview": {
      let rawPathname = url.searchParams.get("pathname");
      if (!rawPathname && request.method === "POST") {
        const contentType = request.headers.get("content-type") ?? "";
        const raw = await request.text();
        if (contentType.includes("application/json")) {
          try {
            const body = JSON.parse(raw) as { pathname?: unknown };
            if (typeof body?.pathname === "string") rawPathname = body.pathname;
          } catch {
            // Fall through to invalid pathname check.
          }
        } else if (contentType.includes("application/x-www-form-urlencoded")) {
          rawPathname = new URLSearchParams(raw).get("pathname");
        }
      }

      const pathname = normalizePathname(rawPathname);
      if (!pathname) {
        return json({ error: "Invalid preview pathname." }, 400);
      }

      await options.exitPreviewMode(pathname);
      if (
        request.method === "POST" &&
        (request.headers.get("content-type") ?? "").includes("application/json")
      ) {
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
      return handleSessionRequest(request, options.route, options.session);
    }

    default:
      return json({ error: "Not found." }, 404);
  }
}
