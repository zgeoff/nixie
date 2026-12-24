import { pickSpanSource } from './pick-span-source.ts';
import type { PendingInput } from './types.ts';

export interface BeforeInputFields {
  readonly inputType: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
}

// An input method and a spelling fix take words that stand in the box as their selection, pasted ones too,
// and give them back changed.
const rewritingInputTypes = new Set(['insertCompositionText', 'insertReplacementText']);

export function buildPendingInput(fields: BeforeInputFields): PendingInput {
  return {
    selection: rewritingInputTypes.has(fields.inputType)
      ? null
      : {
          backward: fields.inputType.endsWith('Backward'),
          end: fields.selectionEnd,
          start: fields.selectionStart,
        },
    source: pickSpanSource(fields.inputType),
  };
}
