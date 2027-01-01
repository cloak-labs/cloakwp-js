import type { PreviewPost } from "@dva-sdk/adapters/web";
import type { SecretRing } from "../auth/secretRing.js";
import type { PreviewModeParams } from "./types.js";
export declare function previewFields(url: URL, post?: PreviewPost): {
    pathname: string;
    postId: string;
    revisionId: string;
    postType: string;
};
/** Both the REST route and DVA exchange enforce the PHP token's post and path. */
export declare function resolveWordPressPreview(token: string, fields: ReturnType<typeof previewFields>, ring: SecretRing, now: number): Promise<{
    ok: true;
    pathname: string;
    data: PreviewModeParams;
    expiresAt: number;
} | {
    ok: false;
    status: number;
    error: string;
}>;
//# sourceMappingURL=wordpress.d.ts.map