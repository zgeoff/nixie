import type { LinkType, NotebookEventKind } from './types.ts';

export const NOTEBOOK_EVENT_KINDS = [
  'notebook.written',
  'notebook.edited',
  'notebook.retired',
  'notebook.linked',
] as const satisfies readonly NotebookEventKind[];

export const NOTE_SUBJECT_TYPE = 'note';
export const EVENT_TARGET_TYPE = 'event';

// A reference with this role names the event a note's text or a link's reason was copied from.
// Forgetting the note erases that event too.
export const COPIED_FROM_ROLE = 'copied-from';

export const LINK_TYPES = [
  'related',
  'cites',
  'part-of',
  'supersedes',
  'disputes',
] as const satisfies readonly LinkType[];

export const MAX_TITLE_LENGTH = 200;
export const MAX_BODY_LENGTH = 20_000;
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 50;
export const MAX_REASON_LENGTH = 500;
export const MAX_FIND_TEXT_LENGTH = 200;
export const MAX_PAGE_SIZE = 200;
