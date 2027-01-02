import type { OutputOf } from '@heynixie/contract';
import type { OwnedItem } from '../../system/owners/types.ts';
import type { MEMORY_VIEWS } from './constants.ts';

export type Recalled = Extract<OutputOf<'memory.recall'>, { readonly kind: 'recalled' }>;

export type MemoryItem = Recalled['items'][number];

export type MemoryVersion = Extract<
  NonNullable<MemoryItem['history']>[number],
  { readonly isRemoved: false }
>;

export type MemoryStateChange = NonNullable<MemoryItem['stateChanges']>[number];

export type MemorySource = MemoryItem['sources'][number];

export type MemoryChange = 'retire' | 'restore' | 'forget';

export type BulkChange = 'move' | 'mark' | 'unmark' | MemoryChange;

export type MemorySubject = MemoryItem['subject'];

export type MemoryNotice = OutputOf<'memory.notices'>['notices'][number];

export type MovedNotice = Extract<MemoryNotice, { readonly change: 'moved' }>;

export type ItemNotice = Exclude<MemoryNotice, MovedNotice>;

export type MemoryListState = 'active' | 'retired' | 'forgotten' | 'new' | 'ending';

export type ListedMemory = OutputOf<'memory.list'>['items'][number];

// A list of the page: self holds the notes about the assistant, and unused what never comes up.
export type MemoryView = (typeof MEMORY_VIEWS)[number]['view'];

// One line of a list, whichever read it came from.
export interface MemoryRow {
  readonly itemID: string;
  readonly shortID: string;
  readonly title: string;
  readonly preview?: string;
  readonly topic?: string;
  readonly meta?: string;

  // whose it is, or null when no words are left to say
  readonly subject: MemorySubject | null;

  // What a change of the item needs, or null for one that is forgotten.
  readonly held: { readonly version: number; readonly state: 'active' | 'retired' } | null;

  // whose it is, and whether every agent sees it
  readonly owned: OwnedItem;
}

// What a part of the page that shows one search takes.
export interface MemoryResultsProps {
  readonly search: MemorySearch;

  // while another list loads in place of this one
  readonly isWaiting: boolean;

  // once its read has loaded, or failed with nothing to show
  readonly onSettled: (hasLoaded: boolean) => void;
}

// The ticked items as they were when you opened a change, sorted by what can be done to them.
export interface PickedRows {
  readonly rows: readonly MemoryRow[];
  readonly active: readonly MemoryRow[];
  readonly retired: readonly MemoryRow[];
  readonly system: readonly MemoryRow[];
  readonly agentLevel: readonly MemoryRow[];
}

export interface MemorySearch {
  readonly query?: string;

  // the item the owner opened, by ID
  readonly item?: string;
  readonly view?: MemoryView;
  readonly topic?: string;
  readonly subject?: MemorySubject;

  // one agent's items, by its ID, or system
  readonly whose?: string;
}
