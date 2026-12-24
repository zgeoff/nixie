import type { PendingInput } from './types.ts';

// A Mac's Control-Y yanks what was last cut in any box, so the text can be anyone's.
const pastedInputTypes = new Set([
  'insertFromPaste',
  'insertFromPasteAsQuotation',
  'insertFromYank',
]);

const restoringInputTypes = new Set(['historyUndo', 'historyRedo']);

// Pasted and dropped text is marked from the browser's input type. An undo and a redo bring text back.
// Every other input is typed.
export function pickSpanSource(inputType: string): PendingInput['source'] {
  if (pastedInputTypes.has(inputType)) {
    return 'pasted';
  }

  if (restoringInputTypes.has(inputType)) {
    return 'restored';
  }

  return inputType === 'insertFromDrop' ? 'dropped' : 'typed';
}
