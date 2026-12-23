import type { CardPart } from '../types.ts';
import { SHORTEST_SCRUBBED_LENGTH } from './constants.ts';

// Whether the scrub leaves a value alone. A card's parts have forms of their own, which never match
// inside a longer number, so a short code is still found.
export function isTooShortToScrub(value: string, cardPart?: CardPart): boolean {
  return cardPart === undefined && value.trim().length < SHORTEST_SCRUBBED_LENGTH;
}
