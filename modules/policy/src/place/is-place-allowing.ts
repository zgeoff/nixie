import type { Effect } from '../types';
import { isReadingCall } from './is-reading-call';
import type { Trust } from './types';

// Effects that no place at any level allows
const neverPlaceEffects: ReadonlySet<Effect> = new Set([
  'spend',
  'account_origin',
  'account_create',
]);

// Whether a place at this level allows a call with these effects. No level allows a spend call or
// one that adds an origin to an account.
export function isPlaceAllowing(trust: Trust, effects: readonly Effect[]): boolean {
  if (effects.some((effect) => neverPlaceEffects.has(effect))) {
    return false;
  }

  if (trust === 'read') {
    return isReadingCall(effects);
  }

  return trust === 'act' || trust === 'self';
}
