import type { PreviewGrant } from "@dva-sdk/core";
import { type SecretInput } from "../auth/secretRing.js";
import type { PreviewModeParams } from "./types.js";
export declare const previewCookieName = "__cloakwp_preview";
export declare const legacyPreviewDataCookieName = "__cloakwp_preview_data";
export type CloakWpPreview = {
    pathname: string;
    data: PreviewModeParams;
};
export declare function encodePreviewGrantSubject(data: PreviewModeParams): string;
export declare function decodePreviewGrant(grant: PreviewGrant | null | undefined): CloakWpPreview | undefined;
export declare function sealPreviewSession(preview: CloakWpPreview, secret: SecretInput, maxAge: number, now?: number): Promise<string>;
export declare function openPreviewSession(value: string | undefined, secret: SecretInput, now?: number): Promise<CloakWpPreview | undefined>;
export type CloakWpPreviewSessionsOptions = {
    secret: SecretInput;
    site?: string;
    source?: string;
    cookieName?: string;
    secure?: boolean;
    /** Opt-in shim for legacy WP PHP GET redirects (`?token=...`). Default: `false`. */
    allowQueryToken?: boolean;
    now?: () => number;
};
/**
 * Create a DVA `previewSessions` manager wired to CloakWP's HMAC key ring and
 * WordPress preview token resolver (POST-to-HttpOnly-cookie exchange).
 */
export declare function createCloakWpPreviewSessions(options: CloakWpPreviewSessionsOptions): {
    cookieName: string;
    issue(grant: PreviewGrant, now?: number): Promise<string>;
    open(token: string): Promise<PreviewGrant | null>;
    authorize(request: Request, scope: {
        path: string;
        locale?: string | undefined;
        region?: string | undefined;
    }): Promise<PreviewGrant | null>;
    cookieHeader(token: string, grant: PreviewGrant, request?: Request): string;
    clearCookieHeader(request?: Request): string;
    clear(request?: Request): Response;
    exchange(request: Request, hooks?: Parameters<(request: Request, hooks?: import("@dva-sdk/adapters/web").PreviewExchangeHooks) => Promise<Response>>[1]): Promise<Response>;
    decodeGrant: typeof decodePreviewGrant;
    authorizePreview(request: Request, path: string): Promise<CloakWpPreview | undefined>;
};
//# sourceMappingURL=session.d.ts.map