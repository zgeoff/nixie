import { pickSpanSource } from './pick-span-source.ts';
import type { PendingInput } from './types.ts';

export interface BeforeInputFields {
  readonly inputType: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
}

// These select a word that stands in the box, a pasted one too, and give it back changed. Safari ends a
// composition in two steps.
const rewrites = new Map<string, PendingInput['rewrite']>([
  ['insertCompositionText', 'over'],
  ['insertReplacementText', 'over'],
  ['deleteByComposition', 'take-out'],
  ['deleteCompositionText', 'take-out'],
  ['insertFromComposition', 'put-back'],
]);

export function buildPendingInput(fields: BeforeInputFields): PendingInput {
  return {
    selection: {
      backward: fields.inputType.endsWith('Backward'),
      end: fields.selectionEnd,
      start: fields.selectionStart,
    },
    rewrite: rewrites.get(fields.inputType) ?? null,
    source: pickSpanSource(fields.inputType),
  };
}
