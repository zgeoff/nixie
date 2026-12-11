import type { DerivedLevel } from './pick-place-level';
import { pickLevelMove } from './plan-place-level';
import type { PlaceKey, PlaceLevel } from './types';

export type PlaceWrite =
  | { readonly kind: 'add'; readonly key: PlaceKey; readonly level: Exclude<PlaceLevel, 'self'> }
  | {
      readonly kind: 'change';
      readonly placeID: string;
      readonly level: Exclude<PlaceLevel, 'self'> | undefined;
    }
  | { readonly kind: 'remove'; readonly placeID: string };

export type PlaceGate =
  | { readonly status: 'open' }
  | { readonly status: 'passkey' }
  | { readonly status: 'refused'; readonly reason: 'not_found' | 'self_entry' };

// An entry of the directory with the level that its mark and the place rules give it.
export interface LeveledEntry {
  readonly placeID: string;
  readonly level: DerivedLevel;
}

// Decides what a change from the places page needs. A change that widens a rule takes the passkey
// check: trusting a place to read or act, unblocking it, marking it known, and removing a block.
// A block, a lower level, a removal and a name never do.
export function pickPlaceGate(entries: readonly LeveledEntry[], write: PlaceWrite): PlaceGate {
  if (write.kind === 'add') {
    return write.level === 'blocked' ? { status: 'open' } : { status: 'passkey' };
  }

  const target = entries.find((entry) => entry.placeID === write.placeID);

  if (target === undefined) {
    return { status: 'refused', reason: 'not_found' };
  }

  if (target.level === 'self') {
    return { status: 'refused', reason: 'self_entry' };
  }

  if (write.kind === 'remove') {
    return target.level === 'blocked' ? { status: 'passkey' } : { status: 'open' };
  }

  if (write.level === undefined) {
    return { status: 'open' };
  }

  return pickLevelMove(target.level, write.level) === 'widening'
    ? { status: 'passkey' }
    : { status: 'open' };
}
