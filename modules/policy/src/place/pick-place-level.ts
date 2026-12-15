import { toPlaceRulePattern } from './to-place-rule-pattern';
import type { DirectoryMark, PlaceKey, PlaceLevel } from './types';

// What the places page and the place tools show for an entry: the level that its mark and the
// blocked places give it. none is an entry with no mark that no block lists.
export type DerivedLevel = PlaceLevel | 'none';

export interface MarkedPlace {
  readonly key: PlaceKey;
  readonly mark: DirectoryMark | null;
}

// The level of an entry, given the destinations that the place-blocked rules in force list.
export function pickPlaceLevel(entry: MarkedPlace, blocked: readonly string[]): DerivedLevel {
  const pattern = toPlaceRulePattern(entry.key).toLowerCase();

  if (blocked.some((listed) => listed.toLowerCase() === pattern)) {
    return 'blocked';
  }

  if (entry.mark === 'self') {
    return 'self';
  }

  return entry.mark === 'known' ? 'known' : 'none';
}

const ranks: Readonly<Record<DerivedLevel, number>> = {
  blocked: 0,
  none: 1,
  known: 2,
  self: 3,
};

// Where a level sits as levels rise: blocked, none, known, self.
export function rankLevel(level: DerivedLevel): number {
  return ranks[level];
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
