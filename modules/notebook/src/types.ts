import type { FeatureKit } from '@heynixie/kernel';
import type { VersionsTables } from '@heynixie/versions';
import type { z } from 'zod';
import type { noteContentSchema } from './notes/notebook-notes.ts';

// active: readable and editable. retired: readable, kept out of the default list and find, and no
// longer edited. forgotten: every event about the note is erased; only its ID, times and version
// numbers remain.
export type NoteState = 'active' | 'retired' | 'forgotten';

export type LinkType = 'related' | 'cites' | 'part-of' | 'supersedes' | 'disputes';

export type LinkTarget =
  | { readonly kind: 'note'; readonly noteID: string }
  | { readonly kind: 'event'; readonly eventID: string };

// The whole content of one version, sealed in its event.
export type NoteContent = z.infer<typeof noteContentSchema>;

// The kinds of the events that hold a version's content.
export type VersionKind = 'notebook.note-written' | 'notebook.note-edited';

// The event that holds one version's content.
export interface VersionEvent {
  readonly eventID: string;
  readonly kind: VersionKind;
}

// The tables hold structure only: IDs, versions, privacy, times and links. Every title, body, tag
// and reason stays sealed in the events, which a read opens by event ID.
export interface NotebookOwnTables {
  notebook_notes: {
    note_id: string;
    state: NoteState;
    is_private: number;
    created_at_ms: number;
    edited_at_ms: number;
    retired_at_ms: number | null;
    forgotten_at_ms: number | null;
  };

  // One row per written or edited event: whether the note was private when it was written.
  notebook_version_privacy: {
    event_id: string;
    note_id: string;
    is_private: number;
    copied_from: string | null;
  };
  notebook_links: {
    link_id: string;
    from_note_id: string;
    target_kind: 'note' | 'event';
    target_id: string;
    type: LinkType;
    at_ms: number;
    copied_from: string | null;

    // the note the link points at, or the note that owns the event it cites
    target_note_id: string | null;
  };

  // Which note each notebook event, and each history record an imported one was copied from,
  // belongs to, so a link to one of them resolves to its note.
  notebook_note_events: { event_id: string; note_id: string };
  notebook_copies: { event_id: string; note_id: string; copied_from: string };
}

export type NotebookTables = VersionsTables<'notebook', 'note'> & NotebookOwnTables;

export interface NotebookScope {
  readonly name: 'notebook';
  readonly tables: NotebookTables;
  readonly subjects: 'notebook.note';
}

export type NotebookKit = FeatureKit<NotebookScope>;

// What every operation needs: the kit, and who the notebook belongs to.
export interface NotebookContext {
  readonly kit: NotebookKit;
  readonly isAssistant: (actorID: string) => boolean;
}

// A note's row, read from the notebook's table joined with its versions item.
export interface NoteRow {
  readonly noteID: string;
  readonly shortID: string;
  readonly state: NoteState;
  readonly version: number;

  // the event that holds the current content; null once forgotten
  readonly contentEvent: VersionEvent | null;
  readonly isPrivate: boolean;
  readonly createdAtMs: number;
  readonly editedAtMs: number;
  readonly retiredAtMs: number | null;
  readonly forgottenAtMs: number | null;
}
