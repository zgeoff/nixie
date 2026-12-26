import type { PartHiding } from '../types.ts';
import { SHORTEST_SCRUBBED_LENGTH } from './constants.ts';

// Whether the scrub leaves a value alone. Lone digits never match inside a longer number, so they are
// found however few they are.
export function isTooShortToScrub(value: string, hide: PartHiding = 'as-text'): boolean {
  return hide === 'as-text' && value.trim().length < SHORTEST_SCRUBBED_LENGTH;
}
