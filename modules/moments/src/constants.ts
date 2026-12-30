export const MOMENT_TYPE = 'moments.moment';
export const TOOL_USE_TYPE = 'moments.tool-use';
export const TOOL_USE_SHORT_ID_PREFIX = 'mtu';
export const MESSAGE_TYPE = 'threads.message';
export const ACTION_TYPE = 'kernel.action';
export const WRITTEN_KIND = 'moments.moment-written';
export const EDITED_KIND = 'moments.moment-edited';
export const TOOL_USE_KEPT_KIND = 'moments.tool-use-kept';
export const LINKED_KIND = 'moments.linked';
export const UNLINKED_KIND = 'moments.unlinked';

// The clear field that holds a stretch's facts beside the versions helpers' own.
export const MOMENTS_CLEAR_KEY = 'moments';
export const MAX_TITLE_LENGTH = 120;
export const MAX_TEXT_LENGTH = 4000;
export const MAX_QUERY_LENGTH = 500;
export const DEFAULT_FIND_LIMIT = 10;
export const MAX_FIND_LIMIT = 50;

// The most moments that an item shows as linked to it.
export const MAX_MARKED_MOMENTS = 100;
export const LINKS_SHOWN = 25;

// The most bytes a page of a moment holds as JSON.
export const MOMENT_PAGE_BYTES = 20_000;

// The least likeness that a search by meaning counts as a match.
export const MIN_SIMILARITY = 0.3;
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const CHANGES_MOMENT = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

export const ERASES_MOMENT = { ...CHANGES_MOMENT, undoable: false } as const;
export const READS_MOMENTS = { ...CHANGES_MOMENT, changesData: false } as const;
