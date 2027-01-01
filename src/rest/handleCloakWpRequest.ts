import {
  privateHeaders,
  hmac,
  previewTokens,
  readBearerToken,
  readPreviewPost,
} from "@dva-sdk/adapters/web";
import { parseSecretRing, type SecretInput } from "../auth/secretRing.js";
import { decodePreviewGrant } from "../preview/session.js";
import {
  previewFields,
  resolveWordPressPreview,
} from "../preview/wordpress.js";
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

async function authorizePreviewFields(
  fields: ReturnType<typeof previewFields> & { token: string | null },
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
  const dvaGrant = await previewTokens(hmac(ring)).open(fields.token);
  if (
    dvaGrant &&
    Number.isSafeInteger(dvaGrant.expiresAt) &&
    dvaGrant.expiresAt > now
  ) {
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

  return resolveWordPressPreview(fields.token, fields, ring, now);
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

      if (
        request.method !== "POST" &&
        (request.method !== "GET" || !allowQueryToken)
      ) {
        return json(
          {
            error:
              request.method === "GET"
                ? "POST required for preview exchange."
                : "Method not allowed.",
          },
          405,
          { Allow: allowQueryToken ? "POST, GET" : "POST" },
        );
      }

      const post =
        request.method === "POST" ? await readPreviewPost(request) : undefined;
      if (post?.ok === false)
        return json({ error: "Invalid preview body." }, post.status);
      const token = post
        ? post.token
        : (readBearerToken(request) ?? url.searchParams.get("token"));
      const authorized = await authorizePreviewFields(
        { ...previewFields(url, post), token },
        previewSecret,
        now,
      );
      if (authorized.ok === false) {
        return json({ error: authorized.error }, authorized.status);
      }

      const { pathname, data } = authorized;
      await options.enablePreviewMode({ data, pathname, maxAge: 60 * 60 });
      const redirect = post?.isForm
        ? post.fields.redirect !== "false"
        : post?.fields.redirect === true;
      if (post && !redirect) return json({ ok: true, pathname, data });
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
      const response = await handleSessionRequest(
        request,
        options.route,
        options.session,
      );
      for (const [name, value] of Object.entries(privateHeaders))
        response.headers.set(name, value);
      return response;
    }

    default:
      return json({ error: "Not found." }, 404);
  }
}
