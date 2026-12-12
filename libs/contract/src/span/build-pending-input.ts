import type { PendingInput } from '../types';
import { pickSpanSource } from './pick-span-source';

export interface BeforeInputFields {
  readonly inputType: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
}

export function buildPendingInput(fields: BeforeInputFields): PendingInput {
  return {
    selection: {
      backward: fields.inputType.endsWith('Backward'),
      end: fields.selectionEnd,
      start: fields.selectionStart,
    },
    source: pickSpanSource(fields.inputType),
  };
}
