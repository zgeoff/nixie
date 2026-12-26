import type { SpanSource } from './types.ts';

const pastedInputTypes = new Set(['insertFromPaste', 'insertFromPasteAsQuotation']);

// Pasted and dropped text is marked from the browser's input type. Every other input is typed,
// including an undo, a redo and a prediction.
export function pickSpanSource(inputType: string): SpanSource {
  if (pastedInputTypes.has(inputType)) {
    return 'pasted';
  }

  return inputType === 'insertFromDrop' ? 'dropped' : 'typed';
}
