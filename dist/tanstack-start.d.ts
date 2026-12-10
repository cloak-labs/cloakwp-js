import { type CloakWpSessionOptions } from "./rest/index.js";
import { type CloakWpPreview, type PreviewTokenPayload } from "./preview/index.js";
type RouteOptions = {
    secret: () => string | undefined;
    previewSecret?: () => string | undefined;
    /** The application's serverFns.base including any router base path. Defaults to /_serverFn. */
    serverFnCookiePath?: string;
    revalidationSecret?: () => string | undefined;
    session?: () => CloakWpSessionOptions | Promise<CloakWpSessionOptions>;
    revalidatePath?: (path: string) => void | Promise<void>;
    /** Supply a signed batch receiver when the CMS expects additional delivery receipts. */
    revalidate?: (request: Request, secret: string | undefined) => Promise<Response>;
    warm?: (paths: readonly string[]) => void;
};
/** Look up the cookie for the page being loaded, including during a server-function request. */
export declare function getCloakWpPreview(pathname: string, secret: string | undefined): Promise<CloakWpPreview | undefined>;
/** Return the editor's signed iframe grant, including its allowed sender origin. */
export declare function getCloakWpBlockPreview(token: string, secret: string | undefined): Promise<PreviewTokenPayload | null>;
/** Bind directly to ANY on a TanStack Start splat route. Credentials are resolved per request. */
export declare function createCloakWpRouteHandler(options: RouteOptions): ({ request, params, }: {
    request: Request;
    params: {
        _splat?: string;
    };
}) => Promise<Response>;
export {};
//# sourceMappingURL=tanstack-start.d.ts.map