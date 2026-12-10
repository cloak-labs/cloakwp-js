export {
  sendBlockHeightToWP,
  getDocumentHeight,
  previewHasBlockContent,
  handleWPBlockIframeMessage,
  watchForDocumentHeightChanges,
  applyPreviewViewportTokens,
  PREVIEW_VIEWPORT_CSS_VARS,
  getConfiguredWpOrigin,
  isTrustedWpOrigin,
  previewOriginsMatch,
  resolvePreviewTargetOrigin,
  sendPreviewReadyToWp,
} from "./acfBlockDecoupledPreview.js";
export type {
  HandlePreviewMessageOptions,
  PreviewMessageContext,
} from "./acfBlockDecoupledPreview";
