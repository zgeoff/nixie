import type { PendingInput } from './types.ts';

const pastedInputTypes = new Set(['insertFromPaste', 'insertFromPasteAsQuotation']);
const restoringInputTypes = new Set(['historyUndo', 'historyRedo']);

// Pasted and dropped text is marked from the browser's input type. Every other input but an undo and
// a redo is typed, a prediction too.
export function pickSpanSource(inputType: string): PendingInput['source'] {
  if (pastedInputTypes.has(inputType)) {
    return 'pasted';
  }

  if (restoringInputTypes.has(inputType)) {
    return 'restored';
  }

  return inputType === 'insertFromDrop' ? 'dropped' : 'typed';
}
