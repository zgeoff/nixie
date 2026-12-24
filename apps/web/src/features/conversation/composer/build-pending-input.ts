import { pickSpanSource } from './pick-span-source.ts';
import type { PendingInput } from './types.ts';

export interface BeforeInputFields {
  readonly inputType: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
}

// These select a word that stands in the box, a pasted one too, and give it back changed. Safari ends a
// composition by taking the word out and writing it again.
const rewritingInputTypes = new Set([
  'insertCompositionText',
  'insertReplacementText',
  'deleteByComposition',
  'deleteCompositionText',
  'insertFromComposition',
]);

export function buildPendingInput(fields: BeforeInputFields): PendingInput {
  return {
    selection: {
      backward: fields.inputType.endsWith('Backward'),
      end: fields.selectionEnd,
      start: fields.selectionStart,
    },
    isRewrite: rewritingInputTypes.has(fields.inputType),
    source: pickSpanSource(fields.inputType),
  };
}
