import type { PreviewModeParams } from "./types.js";
export declare const previewCookieName = "__cloakwp_preview";
export type CloakWpPreview = {
    pathname: string;
    data: PreviewModeParams;
};
export declare function sealPreviewSession(preview: CloakWpPreview, secret: string, maxAge: number, now?: number): Promise<string>;
export declare function openPreviewSession(value: string | undefined, secret: string | undefined, now?: number): Promise<CloakWpPreview | undefined>;
//# sourceMappingURL=session.d.ts.map