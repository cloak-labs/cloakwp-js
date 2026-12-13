import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  openPreviewSession,
  sealPreviewSession,
} from "../dist/preview/session.js";

test("only a correctly signed and unexpired cookie supplies an App Router draft", async () => {
  const preview = {
    pathname: "/projects/example",
    data: {
      postId: "42",
      postType: "project",
      apiMethod: "project",
      revisionId: "",
    },
  };
  const secret = "session secret";
  const now = 20_000;
  const session = await sealPreviewSession(preview, secret, 60, now);
  const [payload, mac] = session.split(".");
  assert.equal(
    mac,
    createHmac("sha256", secret)
      .update("cloakwp:app-preview:v1:" + payload)
      .digest("base64url"),
  );
  const altered = JSON.parse(Buffer.from(payload, "base64url"));
  altered.data.postId = "200";
  const forged =
    Buffer.from(JSON.stringify(altered)).toString("base64url") + "." + mac;

  assert.deepEqual(
    await openPreviewSession(session, secret, now + 1000),
    preview,
  );
  assert.equal(await openPreviewSession(forged, secret, now + 1000), undefined);
  assert.equal(
    await openPreviewSession(session, "other secret", now + 1000),
    undefined,
  );
  assert.equal(
    await openPreviewSession(session, secret, now + 60_000),
    undefined,
  );
  assert.equal(
    await openPreviewSession(JSON.stringify(preview.data), secret, now),
    undefined,
  );
});

test("preview sessions support DVA HMAC key rings and POST-to-HttpOnly-cookie exchange", async () => {
  const { createCloakWpPreviewSessions } = await import(
    "../dist/preview/session.js"
  );
  const preview = {
    pathname: "/projects/example",
    data: {
      postId: "42",
      postType: "project",
      apiMethod: "project",
      revisionId: "43",
    },
  };
  const oldSecret = "old session secret";
  const newSecret = "new session secret";
  const now = 1_893_455_000_000;

  // Cookie sealed with oldSecret opens cleanly with rotated key ring
  const oldCookie = await sealPreviewSession(preview, oldSecret, 60, now);
  assert.deepEqual(
    await openPreviewSession(oldCookie, [newSecret, oldSecret], now + 1000),
    preview,
  );
  assert.deepEqual(
    await openPreviewSession(oldCookie, `${newSecret}, ${oldSecret}`, now + 1000),
    preview,
  );

  // DVA previewSessions POST exchange resolves CloakWP PHP token and sets sealed HttpOnly cookie
  const phpPayload = Buffer.from(
    JSON.stringify({
      previewKey: "post-42",
      pathname: "/projects/example",
      exp: Math.floor(now / 1000) + 300,
    }),
  ).toString("base64url");
  const phpSig = createHmac("sha256", oldSecret)
    .update(phpPayload)
    .digest("base64url");
  const phpToken = `${phpPayload}.${phpSig}`;

  const sessions = createCloakWpPreviewSessions({
    site: "elmworth",
    secret: [newSecret, oldSecret],
    now: () => now,
  });

  const exchangeRes = await sessions.exchange(
    new Request("https://site.test/api/cloakwp/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: phpToken,
        pathname: "/projects/example",
        postId: "42",
        revisionId: "43",
        postType: "project",
      }),
    }),
  );

  assert.equal(exchangeRes.status, 200);
  const setCookie = exchangeRes.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /^__cloakwp_preview=/);
  assert.match(setCookie, /HttpOnly/);
  const cookieValue = decodeURIComponent(
    setCookie.split(";")[0].slice("__cloakwp_preview=".length),
  );

  // Subsequent request authorizes via HttpOnly cookie with BOTH DVA sessions and openPreviewSession
  const authorized = await sessions.authorizePreview(
    new Request("https://site.test/projects/example", {
      headers: { cookie: `__cloakwp_preview=${encodeURIComponent(cookieValue)}` },
    }),
    "/projects/example",
  );
  assert.deepEqual(authorized, preview);
  assert.deepEqual(
    await openPreviewSession(cookieValue, [newSecret, oldSecret], now + 1000),
    preview,
  );
});
