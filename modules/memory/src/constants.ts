import type { MemorySubject } from './types.ts';

export const MEMORY_ITEM_TYPE = 'memory.item';
export const WRITTEN_KIND = 'memory.item-written';
export const EDITED_KIND = 'memory.item-edited';
export const SURFACED_KIND = 'memory.surfaced';

// What a cited subject must be to count as the user's own words.
export const MESSAGE_SOURCE_TYPE = 'threads.message';

// A cited action, which the assistant reads as the result of its tool.
export const ACTION_SOURCE_TYPE = 'kernel.action';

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

// The shown item that says how far in the log the thread was told of changes made elsewhere.
export const SHOWN_NEWS_PREFIX = 'memory-news:all@';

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
export const MAX_GIST_LENGTH = 80;
export const MAX_TOPIC_LENGTH = 40;
export const MAX_TRIGGERS = 5;
export const MAX_TRIGGER_LENGTH = 60;
export const MAX_MERGED_ITEMS = 20;
export const MAX_MOVED_ITEMS = 200;
export const MAX_FORGOTTEN_ITEMS = 100;
export const MAX_READ_VERSIONS = 100;
export const MAX_NAMED_ITEMS = 100;
export const MAX_ID_LENGTH = 64;
export const DEFAULT_RECALL_LIMIT = 20;
export const MAX_RECALL_LIMIT = 100;

// How many items the search that other features call gives at most.
export const ITEM_SEARCH_LIMIT = 10;

// About what one tool result may hold. A recall past it leaves out whole items, and says which.
export const MAX_RECALL_CHARACTERS = 46_000;
export const MAX_QUERY_LENGTH = 2000;
export const MAX_GIVEN_ITEMS = 1000;
export const DEFAULT_PINNED_CORE_TOKENS = 2000;
export const DEFAULT_INDEX_SETTINGS = { tokens: 3000, openTopicItems: 25, topicPage: 200 } as const;

// A folded topic shows this many gists, and a topic with no more has nothing to fold.
export const FOLDED_GISTS = 3;
export const MAX_RELATED_ITEMS = 3;
export const LIST_PAGE = 50;
export const NEW_ITEM_DAYS = 7;
export const ENDING_ITEM_DAYS = 30;
export const DAY_MS = 86_400_000;
export const DEFAULT_NOTICE_LIMIT = 50;
export const MAX_NOTICE_LIMIT = 200;

// How far back the notices look for the topics of an old move.
export const MAX_MOVES_READ = 10_000;
export const LAPSE_EVERY_MS = 60_000;

// A search the assistant or the user asks for takes this floor, below per-turn retrieval's,
// because the request already says that memory matters.
export const DEFAULT_MIN_SIMILARITY = 0.3;
export const DEFAULT_TRIGGER_SETTINGS = { items: 3, minScore: 6.4, minSimilarity: 0.57 } as const;

// What a change does, by the subject of each fact it touches, so a rule can allow edits and still ask
// about the assistant's own notes.
export const SUBJECT_EFFECTS = {
  owner: 'memory.change-owner',
  shared: 'memory.change-shared',
  self: 'memory.change-self',
} as const satisfies Readonly<Record<MemorySubject, string>>;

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
