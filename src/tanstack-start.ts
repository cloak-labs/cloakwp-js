import {
  deleteCookie,
  getCookie,
  setCookie,
  setResponseHeaders,
  setResponseStatus,
} from "@tanstack/react-start/server";
import {
  handleCloakWpRequest,
  type CloakWpSessionOptions,
} from "./rest/index.js";
import { normalizePathname } from "./rest/normalizePathname.js";
import { bytesToBase64Url } from "./auth/crypto.js";
import { parseSecretRing, type SecretInput } from "./auth/secretRing.js";
import {
  openPreviewSession,
  previewCookieName,
  sealPreviewSession,
  verifyPreviewToken,
  type CloakWpPreview,
  type PreviewTokenPayload,
} from "./preview/index.js";

type RouteOptions = {
  secret: () => SecretInput;
  previewSecret?: () => SecretInput;
  /** The application's serverFns.base including any router base path. Defaults to /_serverFn. */
  serverFnCookiePath?: string;
  revalidationSecret?: () => SecretInput;
  /** Allow legacy GET `?token=...` preview redirects. Defaults to `true` during WP plugin migration. */
  allowQueryToken?: boolean;
  session?: () => CloakWpSessionOptions | Promise<CloakWpSessionOptions>;
  revalidatePath?: (path: string) => void | Promise<void>;
  /** Supply a signed batch receiver when the CMS expects additional delivery receipts. */
  revalidate?: (
    request: Request,
    secret: SecretInput,
  ) => Promise<Response>;
  warm?: (paths: readonly string[]) => void;
};

// Server functions share a URL prefix. Give each open draft its own cookie on that prefix.
async function serverFnCookie(path: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(path),
  );
  return previewCookieName + "_" + bytesToBase64Url(new Uint8Array(bytes));
}

/** Look up the cookie for the page being loaded, including during a server-function request. */
export async function getCloakWpPreview(
  pathname: string,
  secret: SecretInput,
): Promise<CloakWpPreview | undefined> {
  const path = normalizePathname(pathname);
  if (!path || !parseSecretRing(secret)) return;
  const session = await openPreviewSession(
    getCookie(await serverFnCookie(path)) ?? getCookie(previewCookieName),
    secret,
  );
  if (session && normalizePathname(session.pathname) === path) return session;
}

/** Return the editor's signed iframe grant, including its allowed sender origin. */
export async function getCloakWpBlockPreview(
  token: string,
  secret: SecretInput,
): Promise<PreviewTokenPayload | null> {
  setResponseHeaders(
    new Headers({
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow",
    }),
  );
  const grant = await verifyPreviewToken(token, secret);
  if (grant.valid) return grant.payload;
  setResponseStatus(401);
  return null;
}

/** Bind directly to ANY on a TanStack Start splat route. Credentials are resolved per request. */
export function createCloakWpRouteHandler(options: RouteOptions) {
  const serverFnPath = normalizePathname(
    options.serverFnCookiePath ?? "/_serverFn",
  );
  if (!serverFnPath)
    throw new TypeError("Invalid Start server function cookie path.");
  return async ({
    request,
    params,
  }: {
    request: Request;
    params: { _splat?: string };
  }) => {
    const route = (params._splat ?? "").split("/").filter(Boolean);
    const secret = (
      route[0] === "preview"
        ? (options.previewSecret ?? options.secret)
        : route[0] === "revalidate"
          ? (options.revalidationSecret ?? options.secret)
          : options.secret
    )();
    let response: Response;
    if (route[0] === "revalidate" && options.revalidate) {
      response = await options.revalidate(request, secret);
    } else {
      response = await handleCloakWpRequest(request, {
        route,
        secret,
        allowQueryToken: options.allowQueryToken,
        session: route[0] === "auth" ? await options.session?.() : undefined,
        async enablePreviewMode({ pathname, data, maxAge }) {
          if (!parseSecretRing(secret))
            throw new Error("CloakWP preview signing is not configured.");
          const secure = new URL(request.url).protocol === "https:";
          const value = await sealPreviewSession(
            { pathname, data },
            secret,
            maxAge,
          );
          const flags = {
            maxAge,
            httpOnly: true,
            secure,
            sameSite: secure ? "none" : "lax",
          } as const;
          setCookie(previewCookieName, value, { ...flags, path: pathname });
          setCookie(await serverFnCookie(pathname), value, {
            ...flags,
            path: serverFnPath,
          });
        },
        async exitPreviewMode(pathname) {
          deleteCookie(previewCookieName, { path: pathname });
          deleteCookie(await serverFnCookie(pathname), { path: serverFnPath });
        },
        revalidatePath(path) {
          if (!options.revalidatePath)
            throw new Error("CloakWP revalidation is not configured.");
          return options.revalidatePath(path);
        },
        scheduleCacheWarming(paths) {
          options.warm?.(paths);
        },
      });
    }
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
}
