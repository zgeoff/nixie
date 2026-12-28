import type { AgentReads, ThreadToolUse } from '@heynixie/agent';
import type {
  ActionOrigin,
  FeatureKit,
  SubjectID,
  SubjectRef,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import type { QueryVector, SearchQueries } from '@heynixie/search';
import type { Message, ReadRecord, Threads } from '@heynixie/threads';
import type { VersionsTables } from '@heynixie/versions';
import type { MOMENT_MESSAGE_TYPES } from './messages/moment-message-types.ts';
import type { MomentItems } from './state/build-moment-items.ts';

type SubjectType = `${string}.${string}`;

export type MomentID = SubjectID<'moments.moment'>;

// The name of a tool as the thread's model called it, how its use ended, and what it read back.
interface ToolUseResult extends Pick<ThreadToolUse, 'name' | 'result'> {
  readonly outcome: string | null;
}

interface TaskOfThread {
  readonly name: string;
  readonly task: SubjectRef;
}

interface LinkedItem {
  readonly subject: SubjectRef;
  readonly words: string;
}

interface DescribedItem {
  readonly shortID: string;

  // null when they can't be read.
  readonly words: string | null;
}

interface LinkedItems {
  // The item's short ID and its words, or null when the user isn't the one that asks.
  readonly describe: (
    wired: WiredRead,
    action: ActionOrigin,
    item: SubjectRef,
  ) => Promise<DescribedItem | null>;

  // What a moment keeps of a tool use's result. A result that holds items keeps which ones they were,
  // and none of their words, so the words go with the item.
  readonly cutResult: (use: ToolUseResult) => string | null;

  // A kept result as the action may read it now, with the words that its items have today.
  readonly readResult: (
    wired: WiredRead,
    action: ActionOrigin,
    use: ToolUseResult,
  ) => Promise<string | null>;

  // The best matches of a query that was encoded before the transaction, up to 10.
  readonly search: {
    readonly encode: (query: string) => Promise<QueryVector>;
    readonly read: (
      wired: WiredRead,
      query: string,
      encoded: QueryVector,
    ) => Promise<readonly LinkedItem[]>;
  };
}

export interface LinkingMoments {
  // The first of them. title is null when the moment can't be read.
  readonly moments: readonly { readonly momentID: MomentID; readonly title: string | null }[];

  // How many active moments link to the item.
  readonly total: number;
}

export type ReadLinksTo = WiredReadPort<
  [action: ActionOrigin, items: readonly SubjectRef[]],
  ReadonlyMap<string, LinkingMoments>
>;

// Who reaches for a moment: an action's actor and cause.
export interface MomentReader {
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

export interface MomentOptions {
  readonly conversationThreadID: string;

  // Asked for every reader, the user too; false hides the thread's moments as if they did not
  // exist. Moments are shared with work that can't read their thread, so answer false only for a
  // thread with an audience of its own. Left out, every moment is shared.
  readonly canReadMoments?: (
    wired: WiredRead,
    reader: MomentReader,
    threadID: string,
  ) => Promise<boolean>;

  // The types of subject that a moment may link to.
  readonly linksTo: readonly [SubjectType, ...SubjectType[]];

  // The user's configured name.
  readonly ownerName: string;

  // The words of what a moment links to, and a search of it. null in an app that has none of it,
  // which then has no links.
  readonly linked: LinkedItems | null;

  // The record and the tool uses of any thread, and the model that runs it.
  readonly readRecord: ReadRecord;
  readonly readToolUses: AgentReads['readToolUses'];
  readonly readThreadModel: AgentReads['readThreadModel'];

  // The task whose thread it is and its name, or null for any other thread.
  readonly readTask: (wired: WiredRead, threadID: string) => Promise<TaskOfThread | null>;

  // A stored message in words, as the user's own page shows it, or null when nothing is left to read.
  readonly wordForUser: (
    wired: WiredRead,
    message: Message,
    threadID: string,
  ) => Promise<string | null>;
}

// The tables hold structure only. Every title, note, reflection and copied word stays sealed in the
// events, which a read opens by event ID.
export interface MomentOwnTables {
  // The stretch of each moment that isn't forgotten, as its current version has it.
  moments_stretches: {
    moment_id: string;
    thread_id: string;
    kept_at_ms: number;

    // Where the moment was kept in the log, which orders a list.
    kept_seq: number;

    // null until its first edit. A link, a retirement and a restoration are no edit.
    edited_at_ms: number | null;
    reflection_count: number;
  };

  // The tool uses copied into each moment, the ones that its edges left behind too.
  moments_tool_uses: {
    subject_id: string | null;
    event_id: string;
    moment_id: string;
    seq: number;

    // At the same place in the log, negative positions come before the message and positive ones
    // come after it. A tool use with its own place has position 0.
    position: number;
    at_ms: number;
    action_id: string | null;
    name: string;
    outcome: string | null;
  };
  moments_links: { event_id: string; moment_id: string; item_type: string; item_id: string };
}

export type MomentTables = VersionsTables<'moments', 'moment'> & MomentOwnTables;

export interface MomentScope {
  readonly name: 'moments';
  readonly tables: MomentTables;
  readonly subjects: 'moments.moment' | 'moments.tool-use';
}

type MomentKit = FeatureKit<MomentScope>;

// What the operations share, built once for each feature.
export interface MomentParts {
  readonly kit: MomentKit;
  readonly items: MomentItems;
  readonly search: SearchQueries;
  readonly messages: Threads<typeof MOMENT_MESSAGE_TYPES>;
  readonly options: MomentOptions;
}

// A part of one thread, between two places in the log, both included.
export interface Stretch {
  readonly threadID: string;
  readonly firstSeq: number;
  readonly lastSeq: number;
}

// Where an entry stands in its thread: its place in the log, and its order at that place.
export interface EntryPlace {
  readonly seq: number;
  readonly position: number;
}

// Where a page of a moment goes on: after a reflection, or after a place in the log. A reflection
// cursor with no ID starts at the first.
export type MomentCursor =
  | { readonly kind: 'start' }
  | { readonly kind: 'reflection'; readonly afterID: string }
  | { readonly kind: 'entry'; readonly after: EntryPlace };
