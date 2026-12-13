import { type SecretInput } from "../auth/secretRing.js";
import type { PreviewModeParams } from "../preview/types.js";
import { type RevalidationRequestOptions } from "../revalidation/request.js";
import { type CloakWpSessionOptions } from "./handleSessionRequest.js";
export type EnablePreviewInput = {
    data: PreviewModeParams;
    pathname: string;
    maxAge: number;
};
export type CloakWpRequestHandlerOptions = RevalidationRequestOptions & {
    route: readonly string[];
    /** Optional dedicated key ring for preview token verification (defaults to `secret`). */
    previewSecret?: SecretInput;
    /** Optional dedicated key ring for revalidation verification (defaults to `secret`). */
    revalidationSecret?: SecretInput;
    /**
     * Allow legacy WordPress PHP GET `?token=...` preview redirects.
     * Defaults to `true` during WP PHP plugin migration; set to `false` to require POST exchange.
     */
    allowQueryToken?: boolean;
    enablePreviewMode: (input: EnablePreviewInput) => void | Promise<void>;
    exitPreviewMode: (pathname: string) => void | Promise<void>;
    session?: CloakWpSessionOptions;
};
export type { CloakWpSessionOptions } from "./handleSessionRequest.js";
export declare function handleCloakWpRequest(request: Request, options: CloakWpRequestHandlerOptions): Promise<Response>;
//# sourceMappingURL=handleCloakWpRequest.d.ts.map