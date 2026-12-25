/** A phone or tablet: nothing to drag from and no Ctrl+V, so the upload boxes word it differently. */
export const TOUCH = globalThis.matchMedia?.('(pointer: coarse)').matches === true;
