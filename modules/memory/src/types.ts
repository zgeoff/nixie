import type { ActionOrigin, Actor, SubjectID, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { SearchQueries } from '@heynixie/search';
import type { VersionsTables } from '@heynixie/versions';

export type MemorySubject = 'owner' | 'shared' | 'self';

// owner: the owner wrote the words, or they come from messages of the owner's alone, in a turn that read
// nothing from outside. untrusted: anything else.
export type Provenance = 'owner' | 'untrusted';

// Who wrote the words of a version. threadID and model are null for the owner and for an import that
// can't tell.
export interface VersionWriter {
  readonly byOwner: boolean;
  readonly threadID: string | null;
  readonly model: string | null;
}

// What a version holds in clear for memory's own projection, so a rebuild over erased payloads gives
// the same rows. byOwner and threadID name who made the change, and are absent on a change no actor
// chose, such as a lapse. writer names who wrote the words that the version shows.
export interface MemoryClear {
  readonly subject?: MemorySubject | undefined;
  readonly provenance?: Provenance | undefined;

  // The same answer for the gist, the topic and the triggers.
  readonly labelsProvenance?: Provenance | undefined;
  readonly untilMs?: number | null | undefined;
  readonly writer?: VersionWriter | undefined;

  // The last version that changed the text or the end time, or that made the fact stop being the owner's.
  readonly wordsVersion?: number | undefined;
  readonly byOwner?: boolean | undefined;
  readonly threadID?: string | null | undefined;
  readonly lapse?: true | undefined;

  // The action of a move, which its versions share.
  readonly moveID?: string | undefined;
}

export interface FactsTable {
  readonly item_id: string;
  readonly version: number;
  readonly subject: MemorySubject;
  readonly provenance: Provenance;
  readonly labels_provenance: Provenance;
  readonly until_ms: number | null;
  readonly words_version: number;
  readonly is_by_owner: 0 | 1;
  readonly thread_id: string | null;
  readonly model: string | null;
}

// Each change that an actor or an end time made here.
export interface ChangesTable {
  readonly change_id: string;
  readonly item_id: string;
  readonly seq: number;
  readonly made_by: 'owner' | 'assistant' | 'end-time';
  readonly thread_id: string | null;
  readonly move_id: string | null;

  // Whether a thread that knows the fact should hear of it: its words, its end time or its state.
  readonly is_news: 0 | 1;
}

interface CitationsTable {
  readonly item_id: string;
  readonly version: number;
  readonly source_type: string;
  readonly source_id: string;
}

// How often a fact came up, and when it last did by any way but its ID.
export interface UsageTable {
  readonly item_id: string;
  readonly searches: number;
  readonly triggers: number;
  readonly related: number;
  readonly named: number;
  readonly first_at_ms: number;
  readonly last_at_ms: number | null;
}

// The newest words of each fact that a thread recalled or wrote, and their place in the log.
interface HeldTable {
  readonly thread_id: string;
  readonly item_id: string;
  readonly words_version: number;
  readonly seq: number;
}

export interface MemoryOwnTables {
  readonly memory_facts: FactsTable;
  readonly memory_changes: ChangesTable;
  readonly memory_citations: CitationsTable;
  readonly memory_usage: UsageTable;
  readonly memory_held: HeldTable;
}

export type MemoryTables = VersionsTables<'memory', 'item'> & MemoryOwnTables;

export interface MemoryScope {
  readonly name: 'memory';
  readonly tables: MemoryTables;
  readonly subjects: 'memory.item';
}

export type MemorySearch = SearchQueries;

export interface IndexSettings {
  // The room for the index, or 0 for no index.
  readonly tokens: number;

  // A topic with more items than this opens folded.
  readonly openTopicItems: number;

  // The gists or topics on one page of a recall.
  readonly topicPage: number;
}

export interface TriggerSettings {
  readonly items: number;
  readonly minScore: number;
  readonly minSimilarity: number;
}

export interface MemoryOptions {
  // Whether an actor is the owner, whose changes need no notice.
  readonly isOwner: (actor: Actor) => boolean;

  // The user's configured name.
  readonly ownerName: string;
  readonly pinnedCoreTokens?: number;
  readonly index?: IndexSettings;
  readonly triggers?: TriggerSettings;

  // Whether a thread hears which facts the owner forgot. Left out: it does.
  readonly tellsForgets?: boolean;

  // The model of a thread, which each version keeps with who wrote it.
  readonly readThreadModel: (
    wired: WiredRead,
    threadID: string,
  ) => Promise<{ readonly model: string } | null>;

  // Where the transcript opened of the thread that asked for an action.
  readonly readTranscript: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
  ) => Promise<{ readonly openedSeq: number } | null>;

  // The distribution's words for another feature's record, or null when the action may not read it.
  // The action is null for a card, which only the owner reads.
  readonly describeRecord: (
    wired: WiredRead,
    action: ActionOrigin | null,
    subject: SubjectRef,
  ) => Promise<string | null>;

  // Whether a message is the owner's own, for an action that cites it.
  readonly probeOwnMessage: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
    messageID: string,
  ) => Promise<boolean>;

  // Whether the turn that asks read text marked as from outside, in a message or a tool's result. Left
  // out: a fact goes by its sources alone.
  readonly probeOutsideText?: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
  ) => Promise<boolean>;

  // Whether a thread may write the assistant's notes about itself. Left out: no thread may.
  readonly readOwnNotesGrant?: (wired: WiredRead, threadID: string) => Promise<boolean>;
}

export type RefusalKind =
  | 'not-found'
  | 'stale'
  | 'unknown-source'
  | 'text-too-long'
  | 'invisible-character'
  | 'until-passed'
  | 'pinned-full'
  | 'not-active'
  | 'not-retired'
  | 'unchanged'
  | 'damaged'
  | 'own-notes-not-allowed'
  | 'empty-move'
  | 'same-topic'
  | 'topic-too-long'
  | 'pinned-subject-move'
  | 'stale-items';

export interface MemoryRefusal {
  readonly kind: RefusalKind;
  readonly message: string;

  // The facts that changed since the page showed them.
  readonly items?: SubjectID<'memory.item'>[] | undefined;
}

type ItemID = SubjectID<'memory.item'>;

export interface Written {
  readonly kind: 'written';
  readonly itemID: ItemID;
  readonly shortID: string;
  readonly version: number;
  readonly wordsVersion: number;
}

export type {
  HistoryVersion,
  ItemSearch,
  RecalledItem,
  ShownSource,
} from './operations/recalled-item-output.ts';

export type MemoryChange = 'remembered' | 'edited' | 'retired' | 'restored' | 'pinned' | 'unpinned';

// available: undo would reverse the change. undone: the owner undid it. changed-since: a later
// change to the item came first, so undo would undo nothing the owner can see.
export type UndoState = 'available' | 'undone' | 'changed-since';
