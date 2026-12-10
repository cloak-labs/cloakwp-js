import {
  base64UrlToBytes,
  bytesToBase64Url,
  constantTimeBytesEqual,
  hmacSha256,
} from "../auth/crypto.js";
import { getPreviewParams } from "./getPreviewParams.js";
import type { PreviewModeParams } from "./types.js";

export const previewCookieName = "__cloakwp_preview";

export type CloakWpPreview = {
  pathname: string;
  data: PreviewModeParams;
};

// Keep the wire format of existing App Router cookies across framework upgrades.
const signature = (payload: string, secret: string) =>
  hmacSha256(secret, "cloakwp:app-preview:v1:" + payload);

export async function sealPreviewSession(
  preview: CloakWpPreview,
  secret: string,
  maxAge: number,
  now = Date.now(),
): Promise<string> {
  const payload = bytesToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({ ...preview, expires: now + maxAge * 1000 }),
    ),
  );
  return `${payload}.${bytesToBase64Url(await signature(payload, secret))}`;
}

export async function openPreviewSession(
  value: string | undefined,
  secret: string | undefined,
  now = Date.now(),
): Promise<CloakWpPreview | undefined> {
  if (!value || !secret || value.length > 4096) return;
  const segments = value.split(".");
  if (segments.length !== 2) return;
  const [payload, digest] = segments;
  if (!/^[\w-]+$/.test(payload) || !/^[\w-]{43}$/.test(digest)) return;
  const supplied = base64UrlToBytes(digest);
  const bytes = base64UrlToBytes(payload);
  if (!supplied || !bytes) return;
  const expected = await signature(payload, secret);
  if (
    supplied.length !== expected.length ||
    !constantTimeBytesEqual(supplied, expected)
  )
    return;

  try {
    const { pathname, data, expires } = JSON.parse(
      new TextDecoder().decode(bytes),
    );
    if (
      typeof pathname !== "string" ||
      !pathname.startsWith("/") ||
      !Number.isSafeInteger(expires) ||
      expires <= now ||
      typeof data?.postId !== "string" ||
      typeof data?.postType !== "string" ||
      typeof data?.revisionId !== "string"
    )
      return;
    const params = getPreviewParams(
      data.revisionId,
      data.postId,
      data.postType,
    );
    if (!("error" in params)) return { pathname, data: params };
  } catch {
    // Invalid session data never enables a privileged WordPress fetch.
  }
}
