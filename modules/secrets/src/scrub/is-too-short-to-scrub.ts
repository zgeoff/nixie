import type { PartHiding } from '../types.ts';
import { SHORTEST_SCRUBBED_LENGTH } from './constants.ts';

// Whether the scrub leaves a value alone. Lone digits never match inside a longer number, so they are
// found however few they are. Nothing keeps a letter from matching inside a word, so a value with no
// digit needs the full length.
export function isTooShortToScrub(value: string, hide: PartHiding = 'as-text'): boolean {
  const isLoneDigits = hide === 'as-lone-digits' && /\d/u.test(value);

  return hide !== 'never' && !isLoneDigits && value.trim().length < SHORTEST_SCRUBBED_LENGTH;
}
