import { toPlaceRulePattern } from './to-place-rule-pattern';
import type { DirectoryMark, PlaceKey, PlaceLevel } from './types';

// What the places page and the place tools show for an entry: the level that its mark and the place
// rules give it. none is an entry with no mark that no place rule lists.
export type DerivedLevel = PlaceLevel | 'none';

// The destinations of the place rules in force, by what each rule does.
export interface PlaceRuleLists {
  readonly blocked: readonly string[];
  readonly read: readonly string[];
  readonly act: readonly string[];
}

export const emptyPlaceRuleLists: PlaceRuleLists = { blocked: [], read: [], act: [] };

export interface MarkedPlace {
  readonly key: PlaceKey;
  readonly mark: DirectoryMark | null;
}

export function pickPlaceLevel(entry: MarkedPlace, lists: PlaceRuleLists): DerivedLevel {
  const pattern = toPlaceRulePattern(entry.key).toLowerCase();

  const isListed = (list: readonly string[]): boolean =>
    list.some((listed) => listed.toLowerCase() === pattern);

  if (isListed(lists.blocked)) {
    return 'blocked';
  }

  if (entry.mark === 'self') {
    return 'self';
  }

  if (isListed(lists.act)) {
    return 'act';
  }

  if (isListed(lists.read)) {
    return 'read';
  }

  return entry.mark === 'known' ? 'known' : 'none';
}

const ranks: Readonly<Record<DerivedLevel, number>> = {
  blocked: 0,
  none: 0.5,
  known: 1,
  read: 2,
  act: 3,
  self: 4,
};

// Where a level sits as levels rise: blocked, known, read, act. self allows as much as act.
export function rankLevel(level: DerivedLevel): number {
  return ranks[level];
}
