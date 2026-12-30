import type { MemoryItems } from '../items/build-memory-items.ts';
import type { MemoryLabels } from '../state/create-memory-labels.ts';
import type { IndexSettings, MemoryOptions, MemorySearch, TriggerSettings } from '../types.ts';

// What every memory operation shares, built once per feature.
export interface MemoryParts extends Pick<
  MemoryOptions,
  | 'isOwner'
  | 'agents'
  | 'readAgentName'
  | 'readThreadModel'
  | 'readTranscript'
  | 'describeRecord'
  | 'readLinksTo'
  | 'countLinksTo'
  | 'readIsHidden'
  | 'readMomentsOf'
  | 'probeOwnMessage'
  | 'probeOwnTurn'
  | 'readOwnNotesGrant'
  | 'scrubText'
> {
  readonly items: MemoryItems;
  readonly labels: MemoryLabels;

  // Recall searches an item's text and labels; a turn's context searches its phrases alone.
  readonly search: MemorySearch;
  readonly phrases: MemorySearch;

  // The user's configured name.
  readonly ownerName: string;
  readonly index: IndexSettings;
  readonly triggers: TriggerSettings;
}
