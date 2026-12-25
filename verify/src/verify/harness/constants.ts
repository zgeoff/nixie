// The header that marks a request as the verify CLI's. A page on another site can't send it without a
// preflight, which the control program never answers.
export const controlHeaderName = 'x-nixie-verify';

// Names the drawing image that a start builds from the worktree. No registry holds it.
export const DRAWING_IMAGE = 'nixie-verify-draw:local';
