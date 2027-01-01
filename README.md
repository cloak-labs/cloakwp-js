# CloakWP

Framework-neutral JavaScript APIs for connecting a decoupled frontend to
WordPress. Framework packages such as `@cloakwp/react` and `@cloakwp/nextjs`
build on these primitives.

## Install

```bash
npm install cloakwp
```

## Protocol modules

- `cloakwp/auth`: session cookie names, Application Password vs legacy JWT
  machine auth, and Web Crypto signing primitives
- `cloakwp/preview`: preview data, WordPress preview-token verification and signed draft sessions
- `cloakwp/revalidation`: signed revalidation request verification and handling
- `cloakwp/rest`: the native `Request`/`Response` CloakWP API handler
  (`preview`, `exit-preview`, `revalidate`, `auth/*`)

These modules use web-platform APIs and do not depend on React or Next.js.

The REST handler reads each request body once through DVA’s web adapter. Preview exchanges and session forms accept up to 32 KiB. Signed revalidation requests accept up to 256 KiB. An oversized body returns HTTP 413. Invalid UTF-8 returns HTTP 400.

## Signed preview sessions

After verifying a WordPress preview request, a host adapter can call `await sealPreviewSession({ pathname, data }, secret, maxAge)` and store the result in the HttpOnly cookie named by `previewCookieName`. The lifetime is in seconds. On a subsequent request, `await openPreviewSession(cookie, secret)` returns the verified pathname and WordPress identifiers or `undefined`. The adapter checks the pathname before reading private content and expires the cookie on preview exit. Both helpers use Web Crypto and preserve the Next.js App Router cookie format.

## TanStack Start

Import `createCloakWpRouteHandler`, `getCloakWpPreview` and `getCloakWpBlockPreview` from `cloakwp/tanstack-start` in a TanStack Start server module. The native route handler binds preview cookies, authentication and signed revalidation to your WordPress installation.

```ts
// src/routes/api.wp.$.ts
import { createFileRoute } from "@tanstack/react-router";
import { createCloakWpRouteHandler } from "cloakwp/tanstack-start";
import { settings, invalidate } from "../cms.server";

export const Route = createFileRoute("/api/wp/$")({
  server: { handlers: { ANY: createCloakWpRouteHandler({
    secret: () => settings.authSecret,
    previewSecret: () => settings.previewSecret,
    revalidationSecret: () => settings.revalidationSecret,
    session: () => ({ wordpressUrl: settings.wordpressUrl, secret: settings.sessionSecret }),
    revalidatePath: invalidate,
  }) } },
});
```

Call `getCloakWpPreview(pathname, previewSecret)` from the request’s page loader. It validates the signed session and returns a draft only for its bound pathname. The browser receives an HttpOnly cookie for that document and a per-draft cookie for Start’s server functions, so independent editor tabs and client-side navigation work. Set `serverFnCookiePath` if the app mounts its server functions somewhere other than `/_serverFn`. Exiting a preview expires both cookies. `getCloakWpBlockPreview(token, secret)` returns the verified editor grant or sets a private 401. For RVC delivery receipts, the optional `revalidate(request, secret)` callback accepts a signed batch receiver. Keep credentials and the handler in server-only code. [TanStack Start server routes](https://tanstack.com/start/latest/docs/framework/react/guide/server-routes)
