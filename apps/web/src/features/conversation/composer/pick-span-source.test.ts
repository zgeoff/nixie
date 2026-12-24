import { expect, test } from 'bun:test';
import { pickSpanSource } from './pick-span-source.ts';

test.each([
  ['insertText', 'typed'],
  ['insertCompositionText', 'typed'],
  ['insertLineBreak', 'typed'],
  ['insertParagraph', 'typed'],
  ['insertReplacementText', 'typed'],
  ['historyUndo', 'restored'],
  ['historyRedo', 'restored'],
  ['insertFromYank', 'restored'],
  ['deleteContentBackward', 'typed'],
  ['', 'typed'],
  ['insertFromPaste', 'pasted'],
  ['insertFromPasteAsQuotation', 'pasted'],
  ['insertFromDrop', 'dropped'],
] as const)('it labels the input type %p as %s', (inputType, source) => {
  expect(pickSpanSource(inputType)).toBe(source);
});
