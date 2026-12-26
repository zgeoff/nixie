import type { JsonValue } from '@heynixie/events';
import type { NoteContent } from '@heynixie/notebook/import';

// The v1 rows the notebook importer reads, as the pinned v1 schema stores them.
export interface V1NoteRow {
  readonly note_id: string;
  readonly short_id: string;
  readonly state: string;
  readonly version: number;
  readonly text_seq: number;
  readonly is_private: number;
  readonly read_at: number | null;
  readonly owner_opened_at: number | null;
  readonly retired_at: number | null;
  readonly retire_at: number | null;
}

export interface V1VersionRow {
  readonly note_id: string;
  readonly version: number;
  readonly seq: number;
  readonly model: string;
}

export interface V1LinkRow {
  readonly from_note_id: string;
  readonly from_item: number;
  readonly target_kind: string;
  readonly target_id: string;
  readonly type: string;
  readonly reason_seq: number | null;
  readonly created_at: number;
}

// What a v1 record's sealed content is in the imported history: its opened fields, nothing because
// v1 never sealed it, erased by a finished forget, lost with no erasure behind it, or absent. It is
// unchecked until the history is staged, because the importer reads only from there.
export type V1Sealed =
  | { readonly kind: 'open'; readonly fields: JsonValue }
  | { readonly kind: 'unsealed' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'lost' }
  | { readonly kind: 'discarded' }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'unchecked' };

// A v1 record whose kind starts with notebook. Its payload is plain JSON text.
export interface V1NotebookRecord {
  readonly sequence: number;
  readonly recorded_at: number;
  readonly kind: string;

  // 'owner' when the owner wrote it, as v1 marks the records of an owner's own request
  readonly content_source: string | null;
  readonly payload: string;
  readonly sealed: V1Sealed;
}

export interface V1NotebookSource {
  readonly notes: readonly V1NoteRow[];
  readonly versions: readonly V1VersionRow[];
  readonly links: readonly V1LinkRow[];
  readonly records: readonly V1NotebookRecord[];

  // the last v1 record's sequence; an event link must point at or below it
  readonly headSequence: number;
}

// What one v1 note becomes. A forgotten note keeps its versions with no content, and its retirement
// and the links from it as erased events.
export interface ImportedVersion {
  readonly version: number;
  readonly sequence: number;
  readonly atMs: number;
  readonly isByOwner: boolean;
  readonly isPrivate: boolean;

  // the model that wrote it
  readonly model: string;

  // null for a forgotten note, and before the staged history is read
  readonly content: NoteContent | null;
}

export interface ImportedRetirement {
  readonly sequence: number;
  readonly atMs: number;
  readonly isByOwner: boolean;
}

export interface ImportedNote {
  readonly noteID: string;
  readonly shortID: string;
  readonly isForgotten: boolean;
  readonly versions: readonly ImportedVersion[];
  readonly retirement: ImportedRetirement | null;

  // when the assistant last read the note, and when the owner last opened it as a private one
  readonly readAtMs: number | null;
  readonly openedAtMs: number | null;

  // notebook.linked records of the note's links this release leaves out, which forgetting the note
  // erases with it
  readonly excludedLinkSequences: readonly number[];

  // the records of versions left out because a later version's text was lost, which forgetting
  // the note erases with it
  readonly skippedVersionSequences: readonly number[];
}

export type ImportedLinkTarget =
  | { readonly kind: 'note'; readonly noteID: string }
  | { readonly kind: 'moment'; readonly momentID: string }
  | { readonly kind: 'memory'; readonly itemID: string }
  | { readonly kind: 'record'; readonly sequence: number };

export interface ImportedLink {
  readonly fromNoteID: string;

  // the number of the checklist item it starts from, or null for the whole note
  readonly item: number | null;
  readonly to: ImportedLinkTarget;
  readonly type: string;

  // the notebook.linked record, which holds the reason sealed; null for a link v1 kept no record of
  readonly sequence: number | null;
  readonly atMs: number;
  readonly isByOwner: boolean;

  // null for a link with no reason, and for one whose note was forgotten
  readonly reason: string | null;
  readonly isForgotten: boolean;

  // the reason v1 sealed was lost with its key, so the link arrives with none
  readonly isReasonLost: boolean;
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface NotebookPlan {
  readonly notes: readonly ImportedNote[];
  readonly links: readonly ImportedLink[];
  readonly refusals: readonly Refusal[];

  // rows read and left out on purpose, each with its table and reason, so none is dropped silently
  readonly excluded: readonly Excluded[];
}
