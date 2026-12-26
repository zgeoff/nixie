import { z } from 'zod';
import { NO_NUMBER_WORDS, noNumber } from './no-number.ts';
import { UNKNOWN_TEXT_WORDS, unknownText } from './unknown-text.ts';

export const textRefusal = z.discriminatedUnion('kind', [noNumber, unknownText]);

type TextRefusal = z.infer<typeof textRefusal>;

const WORDS: Readonly<Record<TextRefusal['kind'], string>> = {
  'no-number': NO_NUMBER_WORDS,
  'unknown-text': UNKNOWN_TEXT_WORDS,
};

export function describeTextRefusal(refusal: TextRefusal): string {
  return WORDS[refusal.kind];
}
