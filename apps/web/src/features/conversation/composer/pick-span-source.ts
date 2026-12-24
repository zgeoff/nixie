import type { PendingInput } from './types.ts';

const pastedInputTypes = new Set(['insertFromPaste', 'insertFromPasteAsQuotation']);
const restoringInputTypes = new Set(['historyUndo', 'historyRedo', 'insertFromYank']);

// Pasted and dropped text is marked from the browser's input type. An undo, a redo
// and a yank, which a Mac's Control-Y does, bring text back. Every other input is typed.
export function pickSpanSource(inputType: string): PendingInput['source'] {
  if (pastedInputTypes.has(inputType)) {
    return 'pasted';
  }

  if (restoringInputTypes.has(inputType)) {
    return 'restored';
  }

  return inputType === 'insertFromDrop' ? 'dropped' : 'typed';
}
