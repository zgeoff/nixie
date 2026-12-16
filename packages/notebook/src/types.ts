import type { Feature, Operation } from '@heynixie/core';

// State.

// active: readable and editable. retired: readable, kept out of the default list and find, and no
// longer edited. forgotten: every event about the note is erased; only its ID, times and version
// numbers remain.
export type NoteState = 'active' | 'retired' | 'forgotten';

export type LinkType = 'related' | 'cites' | 'part-of' | 'supersedes' | 'disputes';

export type LinkTarget =
  | { readonly kind: 'note'; readonly noteID: string }
  | { readonly kind: 'event'; readonly eventID: string };

export interface NoteRow {
  readonly note_id: string;
  readonly short_id: string | null;
  readonly state: NoteState;
  readonly version: number;

  // the written or edited event that holds the current content; null once forgotten
  readonly content_event_id: string | null;
  readonly is_private: number;
  readonly created_at_ms: number;
  readonly edited_at_ms: number;
  readonly retired_at_ms: number | null;
  readonly forgotten_at_ms: number | null;
}

export interface VersionRow {
  readonly note_id: string;
  readonly version: number;
  readonly event_id: string;
  readonly at_ms: number;
  readonly actor_id: string;
  readonly is_private: number;
  readonly copied_from: string | null;
}

export interface LinkRow {
  readonly link_id: string;
  readonly from_note_id: string;
  readonly target_kind: 'note' | 'event';
  readonly target_id: string;
  readonly type: LinkType;
  readonly at_ms: number;
  readonly copied_from: string | null;

  // the note the link points at, or the note that owns the event it cites
  readonly target_note_id: string | null;
}

// Views.

export interface LinkView {
  readonly linkID: string;
  readonly fromNoteID: string;
  readonly to: LinkTarget;

  // the note the link points at, or the note that owns the event it cites
  readonly toNoteID: string | null;
  readonly type: LinkType;
  readonly reason: string | null;
  readonly atMs: number;
}

export interface NoteView {
  readonly noteID: string;

  // The short ID an imported note carried; null for a note written here.
  readonly shortID: string | null;
  readonly state: 'active' | 'retired';
  readonly version: number;
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly isPrivate: boolean;
  readonly createdAtMs: number;
  readonly editedAtMs: number;
  readonly retiredAtMs: number | null;
  readonly links: readonly LinkView[];
  readonly linkedFrom: readonly LinkView[];
}

// Only the assistant sees a forgotten note, because nothing left says whether it was private.
export interface ForgottenNoteView {
  readonly noteID: string;
  readonly shortID: string | null;
  readonly state: 'forgotten';
  readonly version: number;
  readonly createdAtMs: number;
  readonly editedAtMs: number;

  // null when the note was forgotten before an import, at a time the source did not keep.
  readonly forgottenAtMs: number | null;
}

export interface NoteSummary {
  readonly noteID: string;
  readonly shortID: string | null;
  readonly state: NoteState;
  readonly version: number;
  readonly title: string | null;
  readonly tags: readonly string[];
  readonly isPrivate: boolean;
  readonly editedAtMs: number;
}

// A version whose text the reader may see, or one of a forgotten note, which keeps its number, time
// and author with no content.
export interface VersionView {
  readonly version: number;
  readonly eventID: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly isPrivate: boolean;
  readonly title: string | null;
  readonly body: string | null;
  readonly tags: readonly string[] | null;
}

// Operations.

export interface WriteNoteInput {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly isPrivate: boolean;
}

export interface WriteNoteOutput {
  readonly kind: 'written';
  readonly noteID: string;
  readonly version: 1;
}

export interface EditNoteInput {
  readonly noteID: string;

  // The version the edit was made from, when given. An edit from an older version is refused as
  // stale.
  readonly version?: number;
  readonly title?: string;
  readonly body?: string;
  readonly tags?: readonly string[];
  readonly isPrivate?: boolean;
}

export type EditNoteOutput =
  | { readonly kind: 'edited'; readonly noteID: string; readonly version: number }
  | { readonly kind: 'unchanged'; readonly noteID: string; readonly version: number }
  | { readonly kind: 'stale'; readonly noteID: string; readonly version: number }
  | { readonly kind: 'retired'; readonly noteID: string }
  | { readonly kind: 'not-found' };

export interface NoteIDInput {
  // The note's ID, or the short ID an imported note carried.
  readonly noteID: string;
}

export type ReadNoteOutput =
  | { readonly kind: 'found'; readonly note: NoteView | ForgottenNoteView }
  | { readonly kind: 'not-found' };

// Where the next page starts: the edited time and note ID of the last note on the page before.
export interface PageCursor {
  readonly editedAtMs: number;
  readonly noteID: string;
}

export interface ListNotesInput {
  // current (the default): active notes. all: retired notes too, and for the assistant forgotten ones.
  readonly include?: 'current' | 'all';

  // At most this many notes; every note when left out.
  readonly limit?: number;

  // Only notes after this one in the order: most recently edited first, then by note ID.
  readonly after?: PageCursor;
}

export interface FindNotesInput {
  // Matched without regard to case against the title, the body and the tags.
  readonly text?: string;
  readonly tag?: string;
  readonly include?: 'current' | 'all';
  readonly limit?: number;
  readonly after?: PageCursor;
}

// A version written while the note was private, read by anyone but the assistant: its number, time
// and author only.
export interface HiddenVersionView {
  readonly version: number;
  readonly atMs: number;
  readonly actorID: string;
}

export type ReadVersionsOutput =
  | { readonly kind: 'found'; readonly versions: readonly (VersionView | HiddenVersionView)[] }
  | { readonly kind: 'not-found' };

export interface LinkNotesInput {
  readonly fromNoteID: string;
  readonly to: LinkTarget;
  readonly type: LinkType;
  readonly reason?: string;
}

// Each outcome names the notes whose forgetting erases the link, or would have, so a copy of the
// reason elsewhere can go with them.
export type LinkNotesOutput =
  | { readonly kind: 'linked'; readonly linkID: string; readonly noteIDs: readonly string[] }
  | {
      readonly kind: 'already-linked';
      readonly linkID: string;
      readonly noteIDs: readonly string[];
    }
  | {
      readonly kind: 'not-found';
      readonly which: 'from' | 'to';
      readonly noteIDs: readonly string[];
    }
  | { readonly kind: 'same-note'; readonly noteIDs: readonly string[] }
  | { readonly kind: 'cycle'; readonly noteIDs: readonly string[] };

export type RetireNoteOutput =
  | { readonly kind: 'retired' }
  | { readonly kind: 'already-retired' }
  | { readonly kind: 'not-found' };

export interface ForgetNoteInput extends NoteIDInput {
  // The version the caller read. A note that moved past it is refused as stale and kept, so a held
  // forget erases only what its card showed.
  readonly version: number;
}

export type ForgetNoteOutput =
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'already-forgotten' }
  | { readonly kind: 'stale'; readonly version: number }
  | { readonly kind: 'not-found' };

export interface NotebookOperations {
  readonly 'notebook.write': Operation<WriteNoteInput, WriteNoteOutput>;
  readonly 'notebook.edit': Operation<EditNoteInput, EditNoteOutput>;
  readonly 'notebook.read': Operation<NoteIDInput, ReadNoteOutput>;
  readonly 'notebook.list': Operation<ListNotesInput, NoteSummary[]>;
  readonly 'notebook.find': Operation<FindNotesInput, NoteSummary[]>;
  readonly 'notebook.versions': Operation<NoteIDInput, ReadVersionsOutput>;
  readonly 'notebook.link': Operation<LinkNotesInput, LinkNotesOutput>;
  readonly 'notebook.retire': Operation<NoteIDInput, RetireNoteOutput>;
  readonly 'notebook.forget': Operation<ForgetNoteInput, ForgetNoteOutput>;
}

export type Notebook = Feature<NotebookOperations>;

// Events, about { type: 'note', id: noteID }: the public import surface. Written and edited events
// carry the whole content, and their open part carries the version number, and shortID on
// notebook.written when there is one, so a forgotten note keeps its version list.

export interface NoteContent {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly isPrivate: boolean;
}

export interface NoteWrittenPayload extends NoteContent {
  readonly noteID: string;
  readonly shortID: string | null;
}

export interface NoteEditedPayload extends NoteContent {
  readonly version: number;
}

export interface NoteLinkedPayload {
  readonly to: LinkTarget;
  readonly type: LinkType;
  readonly reason: string | null;
}

export type NotebookEvent =
  | { readonly kind: 'notebook.written'; readonly payload: NoteWrittenPayload }
  | { readonly kind: 'notebook.edited'; readonly payload: NoteEditedPayload }
  | { readonly kind: 'notebook.retired'; readonly payload: Readonly<Record<string, never>> }
  | { readonly kind: 'notebook.linked'; readonly payload: NoteLinkedPayload };

export type NotebookEventKind = NotebookEvent['kind'];
