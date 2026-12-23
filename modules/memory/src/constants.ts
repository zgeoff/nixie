import type { MemorySubject } from './types.ts';

export const MEMORY_ITEM_TYPE = 'memory.item';
export const WRITTEN_KIND = 'memory.item-written';
export const EDITED_KIND = 'memory.item-edited';

// The role of the reference from a version to each subject it cites. Citing copies no text, so
// forgetting the cited subject leaves the item and shows the source as forgotten.
export const CITES_ROLE = 'cites';
export const PINNED_FLAG = 'pinned';

// The namespace of the items memory showed in context; the loop passes back shown items of every
// namespace.
export const SHOWN_MEMORY_NAMESPACE = 'memory';

// The namespace of the shown items that say which items a thread was told are pinned. Version 0 says that the
// item is pinned no more.
export const SHOWN_PIN_NAMESPACE = 'memory-pinned';

// The namespace of the shown items that say which pinned items a thread was told would not open.
export const SHOWN_UNREAD_PIN_NAMESPACE = 'memory-pinned-unread';

// The shown item of a block that told of every pinned item, so the shown items after it hold the changes since.
export const ALL_PINS_SHOWN = 'memory-pinned:all@0';

// The clear field that holds memory's own envelope fields beside the versions helpers' own.
export const MEMORY_CLEAR_KEY = 'memory';

export const MEMORY_SUBJECTS = [
  'owner',
  'shared',
  'self',
] as const satisfies readonly MemorySubject[];

// The limit hangs on the subject: a self-note may run longer than a fact about the user.
export const TEXT_LIMITS: Readonly<Record<MemorySubject, number>> = {
  owner: 2000,
  shared: 2000,
  self: 6000,
};

export const MAX_CITED_SOURCES = 20;
export const MAX_GIST_LENGTH = 200;
export const MAX_TOPIC_LENGTH = 100;
export const MAX_TRIGGERS = 10;
export const MAX_TRIGGER_LENGTH = 100;
export const MAX_NAMED_ITEMS = 100;
export const MAX_ID_LENGTH = 64;
export const DEFAULT_RECALL_LIMIT = 20;
export const MAX_RECALL_LIMIT = 50;
export const MAX_QUERY_LENGTH = 2000;
export const MAX_GIVEN_ITEMS = 1000;
export const DEFAULT_PINNED_CORE_TOKENS = 2000;
export const DEFAULT_NOTICE_LIMIT = 50;
export const MAX_NOTICE_LIMIT = 200;
export const LAPSE_EVERY_MS = 60_000;

// A search the assistant or the user asks for takes this floor, below per-turn retrieval's,
// because the request already says that memory matters.
export const DEFAULT_MIN_SIMILARITY = 0.3;
export const DEFAULT_TRIGGER_SETTINGS = { items: 3, minScore: 6.4, minSimilarity: 0.57 } as const;

export const CHANGES_MEMORY = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

export const READS_MEMORY = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;
