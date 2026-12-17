export {
  COPIED_FROM_ROLE,
  EVENT_TARGET_TYPE,
  LINKED_KIND,
  MAX_BODY_LENGTH,
  MAX_REASON_LENGTH,
  MAX_TAGS,
  MAX_TAG_LENGTH,
  MAX_TITLE_LENGTH,
  NOTE_SUBJECT_TYPE,
} from './constants.ts';

export { notebook, type NotebookFeature, type NotebookOptions } from './notebook.ts';
export type { LinkTarget, LinkType, NoteContent, NoteState, NotebookScope } from './types.ts';

export type {
  ForgottenNoteView,
  HiddenVersionView,
  LinkView,
  NoteSummary,
  NoteView,
  VersionView,
} from './views/note-view-schema.ts';
