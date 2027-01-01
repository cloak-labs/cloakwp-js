import { isResourceKey, type ResourceKey } from "@dva-sdk/core";
import {
  hmac,
  privateHeaders,
  readBoundedText,
  signedPublications,
} from "@dva-sdk/adapters/web";
import { bytesToHex, constantTimeEqual, hmacSha256 } from "../auth/crypto.js";
import { parseSecretRing, type SecretInput } from "../auth/secretRing.js";
import { normalizePathname } from "../rest/normalizePathname.js";

const MAX_REVALIDATE_PATHS = 100;
const SIGNATURE_MAX_AGE_SECONDS = 300;

export type RevalidationResult =
  | {
      path: string;
      status: "revalidated";
    }
  | {
      path: string;
      status: "invalid" | "error";
      error: string;
    };

export type ParsedRevalidationBody =
  | {
      valid: true;
      paths: string[];
      invalidResults: RevalidationResult[];
      changes?: ResourceKey[];
    }
  | {
      valid: false;
      error: string;
    };

export type RevalidationRequestOptions = {
  secret?: SecretInput;
  now?: number;
  revalidatePath: (path: string) => void | Promise<void>;
  scheduleCacheWarming: (paths: readonly string[]) => void;
  onChanges?: (
    changes: readonly ResourceKey[],
    paths: readonly string[],
  ) => void | Promise<void>;
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: privateHeaders });
}

export function parseRevalidationBody(rawBody: string): ParsedRevalidationBody {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { valid: false, error: "Request body must be valid JSON." };
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      valid: false,
      error: 'Request body must be an object with a "paths" array.',
    };
  }

  const record = body as Record<string, unknown>;
  const paths = record.paths;
  if (!Array.isArray(paths) || paths.length === 0) {
    return { valid: false, error: '"paths" must be a non-empty array.' };
  }
  if (paths.length > MAX_REVALIDATE_PATHS) {
    return {
      valid: false,
      error: `"paths" cannot contain more than ${MAX_REVALIDATE_PATHS} entries.`,
    };
  }

  const deduplicated = new Set<string>();
  const invalidResults: RevalidationResult[] = [];

  for (const value of paths) {
    const normalized = normalizePathname(value);
    if (!normalized) {
      invalidResults.push({
        path: typeof value === "string" ? value : String(value),
        status: "invalid",
        error:
          "Path must be a canonical absolute pathname without a query or hash.",
      });
      continue;
    }
    deduplicated.add(normalized);
  }

  let changes: ResourceKey[] | undefined;
  if (record.changes !== undefined) {
    if (
      !Array.isArray(record.changes) ||
      !record.changes.every(isResourceKey)
    ) {
      return {
        valid: false,
        error: '"changes" must be an array of valid resource keys.',
      };
    }
    changes = record.changes;
  }

  return {
    valid: true,
    paths: Array.from(deduplicated),
    invalidResults,
    ...(changes !== undefined ? { changes } : {}),
  };
}

/**
 * Verify a revalidation webhook using a DVA key ring (`string | readonly string[]`,
 * supporting comma-separated `"active,previous"` secrets for zero-downtime key rotation).
 *
 * Accepts:
 * 1. Standard DVA signed publications (`dva-time` + `dva-signature`)
 * 2. Legacy CloakWP PHP signatures (`X-CloakWP-Timestamp` + `X-CloakWP-Signature`)
 * 3. Legacy `Authorization: Bearer <secret>` during migration
 */
export async function verifyRevalidationRequest(
  request: Request,
  rawBody: string,
  secret: SecretInput,
  now = Date.now(),
): Promise<boolean> {
  const ring = parseSecretRing(secret);
  if (!ring) {
    return false;
  }

  // Standard DVA HMAC signature headers take explicit precedence when present.
  if (request.headers.has("dva-signature") || request.headers.has("dva-time")) {
    const signer = signedPublications(
      hmac(ring),
      () => now,
      SIGNATURE_MAX_AGE_SECONDS * 1000,
    );
    return signer.authorize(request, rawBody);
  }

  const authorization = request.headers.get("authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) {
    for (const candidate of ring) {
      if (constantTimeEqual(bearer, candidate)) {
        return true;
      }
    }
  }

  const timestamp = request.headers.get("x-cloakwp-timestamp");
  const suppliedSignature = request.headers
    .get("x-cloakwp-signature")
    ?.replace(/^sha256=/i, "");
  if (!timestamp || !/^\d+$/.test(timestamp) || !suppliedSignature) {
    return false;
  }

  const timestampSeconds = Number(timestamp);
  if (
    !Number.isSafeInteger(timestampSeconds) ||
    Math.abs(Math.floor(now / 1000) - timestampSeconds) >
      SIGNATURE_MAX_AGE_SECONDS
  ) {
    return false;
  }

  const normalizedSignature = suppliedSignature.toLowerCase();
  const payload = `${timestamp}.${rawBody}`;
  for (const candidate of ring) {
    const expectedHex = bytesToHex(await hmacSha256(candidate, payload));
    if (constantTimeEqual(normalizedSignature, expectedHex)) {
      return true;
    }
  }
  return false;
}

export async function handleRevalidationRequest(
  request: Request,
  options: RevalidationRequestOptions,
): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  const body = await readBoundedText(request, 262_144);
  if (body.ok === false)
    return json({ error: "Invalid revalidation body." }, body.status);
  const rawBody = body.text;
  if (
    !(await verifyRevalidationRequest(
      request,
      rawBody,
      options.secret,
      options.now,
    ))
  ) {
    return json({ error: "Unauthorized." }, 401);
  }

  const parsed = parseRevalidationBody(rawBody);
  if (parsed.valid === false) {
    return json({ error: parsed.error }, 400);
  }

  const results: RevalidationResult[] = [...parsed.invalidResults];
  const warmedPaths: string[] = [];

  for (const path of parsed.paths) {
    try {
      await options.revalidatePath(path);
      warmedPaths.push(path);
      results.push({ path, status: "revalidated" });
    } catch (error) {
      results.push({
        path,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (parsed.changes && parsed.changes.length > 0 && options.onChanges) {
    await options.onChanges(parsed.changes, warmedPaths);
  }

  if (warmedPaths.length > 0) {
    options.scheduleCacheWarming(warmedPaths);
  }

  const hasInvalid = results.some((result) => result.status === "invalid");
  const hasError = results.some((result) => result.status === "error");
  const status =
    hasError || (hasInvalid && warmedPaths.length > 0)
      ? 207
      : hasInvalid
        ? 400
        : 200;

  return json(
    {
      ok: !hasInvalid && !hasError,
      results,
    },
    status,
  );
}
