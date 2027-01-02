import type { ActionOrigin, Actor, SubjectID, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { SearchQueries } from '@heynixie/search';
import type { AgentLookup, VersionsTables } from '@heynixie/versions';

export type MemorySubject = 'owner' | 'shared' | 'self';

// owner: the owner wrote it, or it cites only messages of the owner's and was written in a turn that
// nobody else's message began. untrusted: anything else.
export type Provenance = 'owner' | 'untrusted';

// The thread and model are null when the user wrote the words or the history lacks those details.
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
  readonly untilMs?: number | null | undefined;
  readonly writer?: VersionWriter | undefined;

  // The last version that changed the text or the end time.
  readonly wordsVersion?: number | undefined;

  // The version of the last edit, when a restore dropped a passed end time after it.
  readonly editedVersion?: number | undefined;

  // Whether the owner approved the words on a card.
  readonly isApproved?: true | undefined;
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
  readonly until_ms: number | null;
  readonly words_version: number;

  // The version whose time dates the last edit.
  readonly edited_version: number;
  readonly is_approved: 0 | 1;
  readonly is_by_owner: 0 | 1;
  readonly thread_id: string | null;
  readonly model: string | null;
}

// Each change that an actor or an end time made here.
export interface ChangesTable {
  readonly change_id: string;
  readonly action_id: string | null;
  readonly item_id: string;
  readonly seq: number;
  readonly made_by: 'owner' | 'assistant' | 'end-time';
  readonly thread_id: string | null;
  readonly move_id: string | null;

  // Whether a thread that knows the fact should hear of it: its words, its end time or its state.
  readonly is_news: 0 | 1;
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

// How well a fact matched, each time a thread was shown it.
interface ScoresTable {
  readonly seq: number;
  readonly thread_id: string;
  readonly item_id: string;
  readonly words_version: number;
  readonly at_ms: number;
  readonly score: number | null;
}

export interface MemoryOwnTables {
  readonly memory_scores: ScoresTable;
  readonly memory_facts: FactsTable;
  readonly memory_changes: ChangesTable;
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

// How many notes dispute an item, and how many replace it.
interface LinkCounts {
  readonly disputes: number;
  readonly supersedes: number;
}

interface LinkedNotes extends LinkCounts {
  // The first of them, each with its title, its checklist item, when the link starts from one, and how
  // it links. The title is null for a note that won't open.
  readonly notes: readonly {
    readonly note: SubjectRef;
    readonly title: string | null;
    readonly item: number | null;
    readonly type: string;
  }[];

  // How many link to it in all.
  readonly total: number;
}

interface LinkedMoments {
  // The first of them, each with its title, or null when it can't be read.
  readonly moments: readonly { readonly moment: SubjectRef; readonly title: string | null }[];

  // How many link to it in all.
  readonly total: number;
}

export interface MemoryOptions {
  // Whether an actor is the owner, whose changes need no notice.
  readonly isOwner: (actor: Actor) => boolean;

  // The user's configured name.
  readonly ownerName: string;

  // Who each caller is, and whose each item is.
  readonly agents: AgentLookup;

  // The name of an agent, for a note about itself that another agent reads, or null for one without
  // a readable name.
  readonly readAgentName: (wired: WiredRead, agentID: string) => Promise<string | null>;

  // Each setting left out takes its default.
  readonly index?: Partial<IndexSettings>;
  readonly triggers?: Partial<TriggerSettings>;

  // Takes every known secret out of a text. A read scrubs the text of an item before it shortens it.
  readonly scrubText: (text: string) => string;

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

  // The notes that link to each item, by the item's ID, for an action that may read them. Left out: a
  // recall shows none.
  readonly readLinksTo?: (
    wired: WiredRead,
    action: ActionOrigin,
    items: readonly SubjectRef[],
  ) => Promise<ReadonlyMap<string, LinkedNotes>>;

  // The counts alone, by the item's ID, for a turn's context, which may not read a note. It counts
  // the notes within the reach of the action's actor. Left out: a turn shows none.
  readonly countLinksTo?: (
    wired: WiredRead,
    action: ActionOrigin,
    items: readonly SubjectRef[],
  ) => Promise<ReadonlyMap<string, LinkCounts>>;

  // The moments that link to each item, by the item's ID, for an action that may read them. Left out:
  // a recall shows none.
  readonly readMomentsOf?: (
    wired: WiredRead,
    action: ActionOrigin,
    items: readonly SubjectRef[],
  ) => Promise<ReadonlyMap<string, LinkedMoments>>;

  // Whether another feature's record is out of this actor's reach, so it can't be cited. Left out:
  // none is.
  readonly readIsHidden?: (
    wired: WiredRead,
    actor: Pick<Actor, 'id'>,
    subject: SubjectRef,
  ) => Promise<boolean>;

  // Whether a source is a message of the owner's own, for an action that cites it.
  readonly probeOwnMessage: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
    source: SubjectRef,
  ) => Promise<boolean>;

  // Whether only the owner's messages came in as the asking turn began.
  readonly probeOwnTurn: (wired: WiredRead, action: AskingAction) => Promise<boolean>;

  // Whether a thread may write the assistant's notes about itself. Left out: no thread may.
  readonly readOwnNotesGrant?: (wired: WiredRead, threadID: string) => Promise<boolean>;
}

export interface AskingAction extends Pick<ActionOrigin, 'cause'> {
  // Its place in the log as it began, before any card, so a port can tell which turn asked.
  readonly startedSeq: number;
}

export type RefusalKind =
  | 'not-found'
  | 'stale'
  | 'unknown-source'
  | 'text-too-long'
  | 'invisible-character'
  | 'until-passed'
  | 'not-active'
  | 'not-retired'
  | 'unchanged'
  | 'damaged'
  | 'own-notes-not-allowed'
  | 'empty-move'
  | 'same-topic'
  | 'topic-too-long'
  | 'stale-items'
  | 'not-own';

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
  StateChange,
} from './operations/recalled-item-output.ts';

export type MemoryChange = 'remembered' | 'edited' | 'retired' | 'restored';

// available: undo would reverse the change. undone: the owner undid it. changed-since: a later
// change to the item came first, so undo would undo nothing the owner can see.
export type UndoState = 'available' | 'undone' | 'changed-since';
