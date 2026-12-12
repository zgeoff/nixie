import type { RuleSource } from '@heynixie/policy/rules';
import type { FoldOrderRequest } from '../fold/write-fold-order';
import type {
  RetopicPlan,
  RetopicPlanResult,
  RetopicSource,
  RetopicTarget,
} from '../retopic/types';
import type { RetopicRequest } from '../retopic/write-retopic';
import type { CitedSources } from '../source/read-cited-sources';
import type { Labels, MemorySource, MemorySubject, VersionRef } from '../types';

export interface ImageRef {
  readonly messageSequence: number;
  readonly image: number;
}

interface WriteCallerFields {
  readonly thread: string;

  // what the calling step had read, so a write labels its text the user's only when the step read
  // nothing else
  readonly stepSources: readonly RuleSource[];

  readonly taskID: string;
  readonly runID: string;
  readonly model: string;
}

interface ConversationWriteCaller extends WriteCallerFields {
  readonly origin: 'conversation';
}

interface TaskWriteCaller extends WriteCallerFields {
  readonly origin: 'task';

  // whether the tool of this write reaches the task only through its self-note grant, so it writes
  // self-notes alone
  readonly isSelfNoteOnly: boolean;
}

export type WriteCaller = ConversationWriteCaller | TaskWriteCaller;

export interface RememberWrite {
  readonly text: string;

  // the events the write cites; code reads each one's record, so no argument sets a source
  readonly eventIDs: readonly number[];

  // the whole label set of the write, as the tool merged it
  readonly labels?: Labels;

  readonly target?: VersionRef;

  // the items whose facts an edit takes in; the new version keeps their sources too
  readonly mergedItemIDs?: readonly string[];

  readonly subject?: MemorySubject;

  readonly until?: number | null;

  readonly image?: ImageRef;
  readonly caller: WriteCaller;
}

export interface LabelEditWrite {
  // the revision the caller read
  readonly target: VersionRef;

  // the whole label set the write applies
  readonly labels: Labels;
  readonly caller: WriteCaller;
}

export interface RetireWrite {
  readonly target: VersionRef;
  readonly caller: WriteCaller;
}

export interface PinWrite {
  readonly target: VersionRef;
  readonly caller: WriteCaller;
}

export interface UnpinWrite {
  readonly itemID: string;
  readonly caller: WriteCaller;
}

export interface WrittenItem {
  readonly itemID: string;
  readonly version: number;
}

// A write that cites events that log.read cannot open. The write changed nothing.
export type RememberOutcome =
  | { readonly status: 'applied'; readonly itemID: string; readonly version: number }
  | { readonly status: 'unknown_event'; readonly eventIDs: readonly number[] };

export interface MemoryWrites {
  readonly remember: (request: RememberWrite) => Promise<RememberOutcome>;
  readonly editLabels: (request: LabelEditWrite) => Promise<WrittenItem>;
  readonly retire: (request: RetireWrite) => Promise<WrittenItem>;
  readonly pin: (request: PinWrite) => Promise<WrittenItem>;
  readonly unpin: (request: UnpinWrite) => Promise<WrittenItem>;

  // the subject of an item, which a rule reads when a call leaves it out
  readonly readItemSubject: (itemID: string) => Promise<MemorySubject>;

  // the cited events as the write reads them, whose rule sources a rule reads for the write
  readonly readCitedSources: (eventIDs: readonly number[]) => Promise<CitedSources>;

  // the sources of items an edit merges, forgotten ones included
  readonly readItemSources: (itemIDs: readonly string[]) => Promise<readonly MemorySource[]>;

  // the labels of an item, which a call that names only some of them keeps the rest of
  readonly readItemLabels: (itemID: string) => Promise<Labels>;

  // the topics that exist, so a write reuses the spelling of one that does
  readonly readTopics: (excludedItemID: string | null) => Promise<readonly string[]>;

  // Moves a whole topic or a list of items to a topic and subject, in one transaction. It writes
  // what a label-only edit writes for each item, and it throws a refusal for a move of nothing, of
  // an unknown item or onto the same topic and subject.
  readonly retopic: (request: RetopicRequest) => Promise<RetopicPlan>;

  // what a move would change, or the refusal it would earn, without writing anything
  readonly readRetopicPlan: (
    source: RetopicSource,
    target: RetopicTarget,
  ) => Promise<RetopicPlanResult>;

  // the IDs of the items that a call's approval card showed, or null when the card is gone
  readonly readRetopicShown: (callSequence: number) => Promise<readonly string[] | null>;

  // Erases the approval card that a call stored with its record when an item the card names is
  // being forgotten, so no copy of its gist outlives the item.
  readonly removeRetopicCardOfForgotten: (
    callSequence: number,
    itemIDs: readonly string[],
  ) => Promise<void>;

  // sets the order a topic's folded rows show their items in, and returns the topic's spelling
  readonly writeFoldOrder: (request: FoldOrderRequest) => Promise<string>;
}

export interface ModelWriteStore {
  readonly writes: MemoryWrites;
}
