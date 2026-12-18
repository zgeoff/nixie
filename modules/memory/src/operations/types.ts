import type { Actor } from '@heynixie/kernel';
import type { MemoryItems } from '../items/build-memory-items.ts';
import type { MemorySearch } from '../types.ts';

// What every memory operation shares, built once per feature.
export interface MemoryParts {
  readonly items: MemoryItems;
  readonly search: MemorySearch;
  readonly phrases: MemorySearch;
  readonly isOwner: (actor: Actor) => boolean;
  readonly pinnedCoreTokens: number;
}
