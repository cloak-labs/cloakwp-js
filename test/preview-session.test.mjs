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
