import { type ResourceKey } from "@dva-sdk/core";
import { type SecretInput } from "../auth/secretRing.js";
export type RevalidationResult = {
    path: string;
    status: "revalidated";
} | {
    path: string;
    status: "invalid" | "error";
    error: string;
};
export type ParsedRevalidationBody = {
    valid: true;
    paths: string[];
    invalidResults: RevalidationResult[];
    changes?: ResourceKey[];
} | {
    valid: false;
    error: string;
};
export type RevalidationRequestOptions = {
    secret?: SecretInput;
    now?: number;
    revalidatePath: (path: string) => void | Promise<void>;
    scheduleCacheWarming: (paths: readonly string[]) => void;
    onChanges?: (changes: readonly ResourceKey[], paths: readonly string[]) => void | Promise<void>;
};
export declare function parseRevalidationBody(rawBody: string): ParsedRevalidationBody;
/**
 * Verify a revalidation webhook using a DVA key ring (`string | readonly string[]`,
 * supporting comma-separated `"active,previous"` secrets for zero-downtime key rotation).
 *
 * Accepts:
 * 1. Standard DVA signed publications (`dva-time` + `dva-signature`)
 * 2. Legacy CloakWP PHP signatures (`X-CloakWP-Timestamp` + `X-CloakWP-Signature`)
 * 3. Legacy `Authorization: Bearer <secret>` during migration
 */
export declare function verifyRevalidationRequest(request: Request, rawBody: string, secret: SecretInput, now?: number): Promise<boolean>;
export declare function handleRevalidationRequest(request: Request, options: RevalidationRequestOptions): Promise<Response>;
//# sourceMappingURL=request.d.ts.map