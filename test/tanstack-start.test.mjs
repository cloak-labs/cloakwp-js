import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createCloakWpRouteHandler } from "cloakwp/tanstack-start";

test("each Start splat uses its configured secret and verifies before invalidation", async () => {
  let sessionReads = 0;
  const paths = [];
  const handler = createCloakWpRouteHandler({
    secret: () => "login-test-key",
    revalidationSecret: () => "publish-test-key",
    session: () => {
      sessionReads++;
      return { wordpressUrl: "https://cms.test", secret: "session" };
    },
    revalidatePath: async (path) => {
      paths.push(path);
    },
  });
  const post = async (secret) => {
    const body = JSON.stringify({ paths: ["/books/"] });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", secret)
      .update(timestamp + "." + body)
      .digest("hex");
    const request = new Request("https://site.test/api/wp/revalidate", {
      method: "POST",
      body,
      headers: {
        "x-cloakwp-timestamp": timestamp,
        "x-cloakwp-signature": "sha256=" + signature,
      },
    });
    return handler({ request, params: { _splat: "revalidate" } });
  };
  assert.equal((await post("login-test-key")).status, 401);
  assert.deepEqual(paths, []);
  const response = await post("publish-test-key");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(paths, ["/books"]);
  assert.equal(sessionReads, 0);
});
