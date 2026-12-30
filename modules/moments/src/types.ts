import type { AgentReads, ThreadToolUse } from '@heynixie/agent';
import type {
  ActionOrigin,
  Actor,
  FeatureKit,
  SubjectID,
  SubjectRef,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import type { QueryVector, SearchQueries } from '@heynixie/search';
import type { Message, ReadRecord, Threads } from '@heynixie/threads';
import type { AgentLookup, VersionsTables } from '@heynixie/versions';
import type { MOMENT_MESSAGE_TYPES } from './messages/moment-message-types.ts';
import type { MomentItems } from './state/build-moment-items.ts';

type SubjectType = `${string}.${string}`;

export type MomentID = SubjectID<'moments.moment'>;

// The name of a tool as the thread's model called it, how its use ended, and what it read back.
interface ToolUseResult extends Pick<ThreadToolUse, 'name' | 'result'> {
  readonly outcome: string | null;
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

  // A moment can keep item IDs without giving every reader access to the items' words.
  readonly cutResult: (use: ToolUseResult) => string | null;

  // A kept result as the action may read it now, with the words that its items have today.
  readonly readResult: (
    wired: WiredRead,
    action: ActionOrigin,
    use: ToolUseResult,
  ) => Promise<string | null>;

  // Whether an item is out of this actor's reach, so a moment shows none of it.
  readonly readIsHidden: (
    wired: WiredRead,
    actor: Pick<Actor, 'id'>,
    item: SubjectRef,
  ) => Promise<boolean>;

  // The best matches of a query that was encoded before the transaction, up to 10, among the items
  // that the action's actor may read.
  readonly search: {
    readonly encode: (query: string) => Promise<QueryVector>;
    readonly read: (
      wired: WiredRead,
      action: ActionOrigin,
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

export interface MomentOptions {
  readonly conversationThreadID: string;

  // The actor of the agent that works on the conversation, which hears only of its own moments and the
  // system ones.
  readonly threadActor: Pick<Actor, 'id'>;

  // Who each caller is, and whose each moment is.
  readonly agents: AgentLookup;

  // The types of subject that a moment may link to.
  readonly linksTo: readonly [SubjectType, ...SubjectType[]];

  // The user's configured name.
  readonly ownerName: string;

  // The words of what a moment links to, and a search of it. null in an app that has none of it,
  // which then has no links.
  readonly linked: LinkedItems | null;

  // The record and the tool uses of any thread, and the model that runs it.
  readonly readRecord: ReadRecord;

  // Another message type the log shows, with its position in the inbox that heard or wrote it.
  readonly messageReference?: {
    readonly type: SubjectType;
    readonly readSeq: WiredReadPort<[inboxID: string, messageID: string], number | null>;
  };
  readonly readToolUses: AgentReads['readToolUses'];
  readonly readThreadModel: AgentReads['readThreadModel'];

  // The task whose thread it is and its name, or null for any other thread.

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
