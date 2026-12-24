import type { Actor } from '@heynixie/kernel';
import type { MemoryItems } from '../items/build-memory-items.ts';
import type { MemorySearch } from '../types.ts';

// What every memory operation shares, built once per feature.
export interface MemoryParts {
  readonly items: MemoryItems;

  // Recall searches an item's text and labels; a turn's context searches its phrases alone.
  readonly search: MemorySearch;
  readonly phrases: MemorySearch;
  readonly isOwner: (actor: Actor) => boolean;

  // The user's configured name.
  readonly ownerName: string;
  readonly pinnedCoreTokens: number;
}
