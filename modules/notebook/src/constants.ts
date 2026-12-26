import type { LinkType } from './types.ts';

export const NOTE_SUBJECT_TYPE = 'notebook.note';

// A reference with this role names the event a note's text or a link's reason was copied from.
// Forgetting the note erases that event too.
export const COPIED_FROM_ROLE = 'copied-from';

// A reference with this role names what a link points at. A forget doesn't follow it, so the link
// stays and reads as gone.
export const LINKS_TO_ROLE = 'links-to';
export const WRITTEN_KIND = 'notebook.note-written';
export const EDITED_KIND = 'notebook.note-edited';
export const RETIRED_KIND = 'notebook.note-retired';
export const LINKED_KIND = 'notebook.linked';
export const UNLINKED_KIND = 'notebook.unlinked';
export const NOTE_READ_KIND = 'notebook.note-read';
export const PRIVATE_OPENED_KIND = 'notebook.private-opened';

export const LINK_TYPES = [
  'supersedes',
  'disputes',
  'part-of',
  'cites',
  'related',
] as const satisfies readonly LinkType[];

// What the flag of a private note does, in the words the model reads on each tool that sets it.
export const PRIVATE_FLAG_TEXT =
  "true asks {{ owner.name }} not to read the note in nixie's app, and changes nothing for you. {{ owner.nameAtSentenceStart }} can still see its words in activity and in a tool's details.";

export const MAX_TITLE_CHARS = 200;
export const MAX_TAGS = 10;
export const MAX_TAG_CHARS = 40;
export const MAX_REASON_CHARS = 200;
export const MAX_TARGET_ID_CHARS = 200;
export const MAX_QUERY_CHARS = 500;
export const MAX_ITEM_CHARS = 500;
export const MAX_ITEM_DETAIL_CHARS = 2000;
export const MAX_SECTION_CHARS = 120;
export const NOTES_PER_PAGE = 20;
export const VERSIONS_PER_PAGE = 50;
export const BROKEN_LINKS_SHOWN = 50;
export const LINKS_SHOWN = 25;
export const PART_BYTES = 20_000;

// How close in meaning a note has to be to match.
export const MIN_SIMILARITY = 0.3;

export const READS_NOTES = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

export const CHANGES_NOTES = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;
