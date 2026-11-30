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

## Signed preview sessions

After verifying a WordPress preview request, a host adapter can call `await sealPreviewSession({ pathname, data }, secret, maxAge)` and store the result in the HttpOnly cookie named by `previewCookieName`. The lifetime is in seconds. On a subsequent request, `await openPreviewSession(cookie, secret)` returns the verified pathname and WordPress identifiers or `undefined`. The adapter checks the pathname before reading private content and expires the cookie on preview exit. Both helpers use Web Crypto and preserve the Next.js App Router cookie format.
