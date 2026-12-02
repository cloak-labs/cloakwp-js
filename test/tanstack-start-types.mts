import type { CloakWpPreview, PreviewTokenPayload } from "cloakwp/preview";
import type {
  getCloakWpPreview,
  getCloakWpBlockPreview,
} from "cloakwp/tanstack-start";

declare const page: Awaited<ReturnType<typeof getCloakWpPreview>>;
declare const block: Awaited<ReturnType<typeof getCloakWpBlockPreview>>;
const session: CloakWpPreview | undefined = page;
const grant: PreviewTokenPayload | null = block;

// @ts-expect-error A request can lack a signed page session.
const requiredPage: CloakWpPreview = page;
// @ts-expect-error An invalid editor token returns null.
const requiredBlock: PreviewTokenPayload = block;
