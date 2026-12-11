import { rankLevel } from './pick-place-level';
import type { DerivedLevel } from './pick-place-level';
import type { PlaceLevel } from './types';

// What a change of one entry's level does to the place rules and the mark.
export interface PlaceLevelPlan {
  // the place rules that list the entry's key afterwards
  readonly lists: {
    readonly blocked: boolean;
    readonly read: boolean;
    readonly act: boolean;
  };

  // true when the entry holds the mark known afterwards
  readonly isMarked: boolean;
}

// The rule lists and the mark that give an entry a level. blocked lists the key in place-blocked
// only. read and act list it in place-read, and act also in place-act. known lists it nowhere.
export function planPlaceLevel(level: Exclude<PlaceLevel, 'self'>): PlaceLevelPlan {
  return {
    lists: {
      blocked: level === 'blocked',
      read: level === 'read' || level === 'act',
      act: level === 'act',
    },
    isMarked: level !== 'blocked',
  };
}

// A change narrows when it lowers the level, and widens when it raises it or lifts a block.
export function pickLevelMove(
  from: DerivedLevel,
  to: DerivedLevel,
): 'narrowing' | 'widening' | 'same' {
  if (from === to) {
    return 'same';
  }

  return rankLevel(to) < rankLevel(from) ? 'narrowing' : 'widening';
}
