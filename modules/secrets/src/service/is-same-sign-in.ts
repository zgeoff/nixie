import { isDeepStrictEqual } from 'node:util';
import type { KeptSignIn } from './attach-use.ts';

// Whether both sign in at the same places with the same client. Whose account it is may differ.
export function isSameSignIn(next: KeptSignIn, before: KeptSignIn): boolean {
  const { account: _next, ...nextPlaces } = next;
  const { account: _before, ...placesBefore } = before;

  return isDeepStrictEqual(nextPlaces, placesBefore);
}
