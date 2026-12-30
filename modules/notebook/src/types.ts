import type {
  ActionOrigin,
  Actor,
  SubjectRef,
  WiredRead,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import type { SearchQueries } from '@heynixie/search';
import type { AgentLookup, HeldItem, VersionsTables } from '@heynixie/versions';
import type { z } from 'zod';
import type { checklistItemSchema, noteContentSchema } from './notes/notebook-notes.ts';

export type LinkType = 'supersedes' | 'disputes' | 'part-of' | 'cites' | 'related';

// The whole content of one version, sealed in its event.
export type NoteContent = z.infer<typeof noteContentSchema>;

export type ChecklistItem = z.infer<typeof checklistItemSchema>;

interface NotesTable {
  readonly note_id: string;

  // set by a write or an edit alone
  readonly edited_at_ms: number;
  readonly is_private: number;
  readonly retire_at_ms: number | null;

  // from earlier installs that recorded the owner's private note opens
  readonly opened_at_ms: number | null;

  // by the assistant
  readonly read_at_ms: number | null;
}

export interface LinksTable {
  // the event that holds the reason
  readonly event_id: string;
  readonly from_id: string;

  // the number of a checklist item, or null for a link from the whole note
  readonly item: number | null;
  readonly to_type: string;
  readonly to_id: string;
  readonly type: LinkType;
  readonly at_ms: number;
}

// The tables hold structure only: IDs, versions, privacy, times and links. Every title, text, tag
// and reason stays sealed in the events.
export interface NotebookOwnTables {
  readonly notebook_notes: NotesTable;
  readonly notebook_links: LinksTable;
}

export type NotebookTables = VersionsTables<'notebook', 'note'> & NotebookOwnTables;

export interface NotebookScope {
  readonly name: 'notebook';
  readonly tables: NotebookTables;
  readonly subjects: 'notebook.note';
}

// The app's words for another feature's record, such as a memory's gist. The action is null for a
// card, which only the user reads. The answer is null when the action may not read the record.
export type DescribeRecord = WiredReadPort<
  [action: ActionOrigin | null, subject: SubjectRef],
  string | null
>;

// The subject types that a link may point at beside a note. Only a memory can be superseded or
// disputed.
export interface LinkTargets {
  readonly memory: readonly string[];
  readonly moment: readonly string[];

  // records of the log, such as a message
  readonly event: readonly string[];
}

export interface NotebookOptions {
  // Whether an actor is the user.
  readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean;

  // The thread that hears when the user forgot a note.
  readonly threadID: string;

  // The actor that reads that thread, which hears of a forgotten note only when it could read it.
  readonly threadActor: Pick<Actor, 'id'>;
  readonly ownerName: string;

  // Who each caller is, and whose each note is.
  readonly agents: AgentLookup;

  // Whether another feature's record is out of this actor's reach, so a link shows none of it. Left
  // out: none is.
  readonly readIsHidden?: WiredReadPort<[actor: Pick<Actor, 'id'>, subject: SubjectRef], boolean>;
  readonly describeRecord: DescribeRecord;

  // Whether another feature's record is retired, or false when the action may not read it.
  readonly readIsRetired: WiredReadPort<[action: ActionOrigin, subject: SubjectRef], boolean>;

  // The ID that the assistant reads for a record, also once the record is forgotten, or null for a
  // record with none.
  readonly readShortID: (wired: WiredRead, subject: SubjectRef) => Promise<string | null>;

  // The model that a thread runs on, kept with each version the thread writes.
  readonly readThreadModel: (
    wired: WiredRead,
    threadID: string,
  ) => Promise<{ readonly model: string } | null>;

  // Takes every known secret out of a text. A read scrubs a note's text before it cuts it.
  readonly scrubText: (text: string) => string;

  // The user's time zone, for a note that retires on a date.
  readonly readZone: (wired: WiredRead) => Promise<string>;

  readonly linksTo: LinkTargets;

  readonly noteChars: number;
}

// What the operations share.
export interface NotebookParts extends NotebookOptions {
  readonly search: SearchQueries;
  readonly writeForgottenNews: (tx: WriteTx<NotebookScope>, note: ForgottenNote) => Promise<void>;
}

interface ForgottenNote {
  readonly noteID: string;
  readonly shortID: string;
}

// A note that isn't forgotten, from the notebook's tables. Nothing here opens a sealed event.
export interface NoteRow extends HeldItem {
  readonly noteID: string;
  readonly shortID: string;
  readonly version: number;
  readonly firstVersion: number;
  readonly isRetired: boolean;
  readonly isPrivate: boolean;
  readonly editedAtMs: number;
  readonly retireAtMs: number | null;
  readonly readAtMs: number | null;
}

// How many notes dispute one record, and how many replace it.
export interface LinkCounts {
  readonly disputes: number;
  readonly supersedes: number;
}

export type CountLinksTo = WiredReadPort<
  [action: ActionOrigin, items: readonly SubjectRef[]],
  ReadonlyMap<string, LinkCounts>
>;

// The notes that link to one record, for another feature to show beside it.
export interface LinksTo extends LinkCounts {
  // up to 25, with a null title for a note that won't open
  readonly notes: readonly {
    readonly noteID: string;
    readonly title: string | null;
    readonly item: number | null;
    readonly type: LinkType;
  }[];
  readonly total: number;
}

export type ReadLinksTo = WiredReadPort<
  [action: ActionOrigin, items: readonly SubjectRef[]],
  ReadonlyMap<string, LinksTo>
>;

// The whole current version of a note, for a feature that takes a note as its input.
export interface NoteText {
  readonly text: string;
}
