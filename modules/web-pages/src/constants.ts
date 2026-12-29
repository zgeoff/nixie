import type { WebSettings } from './types.ts';

export const PAGE_SUBJECT_TYPE = 'web.page';
export const PAGE_SHORT_ID_PREFIX = 'pag';
export const LINKS_SUBJECT_TYPE = 'web.links';

export const WEB_KINDS = {
  fetched: 'web.fetched',
  linked: 'web.linked',
} as const;

const MIB = 1024 * 1024;

export const MOST_FILE_BYTES = 25 * MIB;

export const DEFAULT_WEB_SETTINGS: WebSettings = {
  pageBytes: 2 * MIB,
  pictureBytes: 5 * MIB,
  pictureLongEdge: 1568,
  timeLimitMs: 15_000,
  redirects: 5,
  partBytes: 20_000,
  linkPathChars: 24,
  transcriptBytes: 20 * MIB,
  copyMs: 5 * 60_000,
  pauseMs: 30_000,
  mostPauseMs: 5 * 60_000,
  pauseWaitMs: 5000,
  typedAddressCovers: 'redirects',
};

// How many times one fetch or one search is sent.
export const MOST_TRIES = 3;

// The text of a page can take more bytes than its body, as a page in another charset does in UTF-8.
export const TEXT_BYTES_PER_BODY_BYTE = 3;

// What the sandbox gets to start, read one page and answer.
export const READ_LIMIT_MS = 60_000;

export const NOTHING_REACHED = {
  changesData: false,
  undoable: false,
  destinations: [],
  widensAccess: false,
  uses: [],
  price: 0,
} as const;
