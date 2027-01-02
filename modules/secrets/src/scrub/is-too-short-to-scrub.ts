import type { PartHiding } from '../types.ts';
import { SHORTEST_SCRUBBED_LENGTH } from './constants.ts';

// Whether the scrub leaves a value alone. Lone digits match only where they stand alone, so they are
// found however few they are. One letter or mark is a word of ordinary text by itself, and a gap is no
// word at all.
export function isTooShortToScrub(value: string, hide: PartHiding = 'as-text'): boolean {
  if (hide === 'as-lone-digits') {
    return /^\D?$/u.test(value.trim());
  }

  return hide === 'as-text' && value.trim().length < SHORTEST_SCRUBBED_LENGTH;
}
