import type { JsonObject } from '@heynixie/kernel';
import { collectArgumentForms } from '../tools/collect-argument-forms.ts';
import type { ToolCorrection } from '../types.ts';

export interface CorrectedForms {
  // The input form as the server lists it, and as the assistant reads it.
  readonly listed: JsonObject;
  readonly shown: JsonObject;

  // The full name of each tool of the server that only reads.
  readonly readers: ReadonlySet<string>;
}

// Why a correction doesn't fit the tool as the server lists it now, or null when it does.
export function findCorrectionFault(
  correction: ToolCorrection,
  forms: CorrectedForms,
): string | null {
  const named = collectArgumentForms(forms.listed);
  const key = correction.repeatKey;

  const wanted = [
    ...Object.keys(correction.destinations),
    ...(correction.amount === null ? [] : [correction.amount]),
    ...(correction.content ?? []),
    ...(key === null ? [] : [key]),
  ];

  const missing = [...new Set(wanted)].filter((name) => !named.has(name));

  if (missing.length > 0) {
    return `your correction names ${missing.join(', ')}, which its form lacks`;
  }

  if (key !== null && collectArgumentForms(forms.shown).has(key)) {
    return `your correction fills in ${key}, which nixie can't take out of its form`;
  }

  return correction.check === null || forms.readers.has(correction.check)
    ? null
    : `your correction checks with ${correction.check}, and the server lists no such tool that only reads`;
}
