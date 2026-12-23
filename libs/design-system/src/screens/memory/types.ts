import type { MemoryOrigin, TopicCount } from '../../components/types.ts';

// a day as `2026-11-10`, which sorts as text
export type Day = string;

export interface RememberedMemory {
  readonly changedAt?: Day;
  readonly endsAt?: Day;
  readonly id: string;
  readonly isKept: boolean;
  readonly isPutAway: boolean;
  readonly learnedAt: Day;

  // a word other memories may share, so a fix here may be needed there
  readonly mention?: { readonly search: string; readonly words: string };

  // the short name a block shows
  readonly name?: string;
  readonly origin: MemoryOrigin;
  readonly quote?: string;
  readonly text: string;

  // a path, such as `Travel/Lisbon`
  readonly topic: string;
  readonly usedAt: Day;
}

export interface Listed {
  readonly memories: readonly RememberedMemory[];

  // how many more match and are put away
  readonly putAwayCount: number;
  readonly selectedID: string;
  readonly title: string;
  readonly topics: readonly TopicCount[];
}

// what an invented memory says of itself. The rest is filled in when the page's list is made.
export type WrittenMemory = Omit<RememberedMemory, 'id' | 'isKept' | 'isPutAway' | 'usedAt'> & {
  readonly isKept?: boolean;
  readonly isPutAway?: boolean;
};

export interface Phrases {
  readonly facts: readonly string[];
  readonly subjects: readonly string[];
}

export type MemoryGroup = 'ending' | 'guesses' | 'kept' | 'new' | 'putAway' | 'resting';

// what the page lists. Words in the search box come first.
export type MemoryPlace =
  | { readonly group: MemoryGroup; readonly kind: 'group' }
  | { readonly kind: 'home' }
  | { readonly kind: 'topic'; readonly topic: string };
