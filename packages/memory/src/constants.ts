import type { MemoryEventKind, MemorySubject } from './types.ts';

export const MEMORY_EVENT_KINDS = [
  'memory.remembered',
  'memory.edited',
  'memory.retired',
  'memory.restored',
  'memory.pinned',
  'memory.quoted',
] as const satisfies readonly MemoryEventKind[];

// Every event of one item has this subject type and the item's ID, so forgetting the item erases
// them all, and an event elsewhere that copies an item's text names this as its 'copies' target.
export const ITEM_SUBJECT_TYPE = 'memory-item';

// The role and target type of the reference from a version to each event it cites. Citing copies no
// text, so forgetting the cited event leaves the item and shows the source as forgotten.
export const CITES_ROLE = 'cites';
export const EVENT_TARGET_TYPE = 'event';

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

export const MAX_CITED_EVENTS = 20;
export const MAX_GIST_LENGTH = 200;
export const MAX_TOPIC_LENGTH = 100;
export const MAX_TRIGGERS = 10;
export const MAX_TRIGGER_LENGTH = 100;
export const MAX_NAMED_ITEMS = 100;
export const MAX_ID_LENGTH = 64;
export const DEFAULT_RECALL_LIMIT = 20;
export const MAX_RECALL_LIMIT = 50;
export const MAX_QUERY_LENGTH = 2000;
export const DEFAULT_PINNED_CORE_TOKENS = 2000;
export const DEFAULT_NOTICE_LIMIT = 50;
export const MAX_NOTICE_LIMIT = 200;
export const LAPSE_EVERY_MS = 60_000;
export const ENCODE_EVERY_MS = 2000;

// How many items one encoder pass reads, so a long backlog never holds a pass for long.
export const ENCODE_BATCH_ITEMS = 16;

// A search the assistant or the user asks for takes this floor, below per-turn retrieval's,
// because the request already says that memory matters.
export const DEFAULT_MIN_SIMILARITY = 0.3;
export const DEFAULT_TRIGGER_SETTINGS = { items: 3, minScore: 6.4, minSimilarity: 0.57 } as const;

// The encoder's model is trained so that its first numbers carry most of a vector's meaning. Each
// stored number is an int8 over this range of the normalised value.
export const STORED_WIDTH = 256;
export const STORED_RANGE = 0.3;
export const STORED_MAX = 127;
