import type {
  ContextBlock,
  ContextQuery,
  IdleWake,
  RequestEnded,
  RequestVerdict,
  TurnEnded,
} from '@heynixie/agent';
import type {
  PrepareContext,
  ReadTx,
  Scope,
  SubjectRef,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { OwnThreads, RunnerOptions } from '@heynixie/threads';

// What a thread runs with. Read when a step begins, in the feature's own transaction.
export interface ThreadSetUp {
  readonly system: string;

  // The name of the model the thread chose, which the distribution finds. null takes its kind's.
  readonly model?: string | null;

  readonly canEndSilently?: boolean;
  readonly idleWake?: IdleWake;
  readonly hasHeadsUp?: boolean;
  readonly keepsRetrying?: boolean;
  readonly requestLimit?: number | null;
}

// What the model said to the thread, in the transaction that keeps it.
export interface Reply {
  readonly threadID: string;
  readonly run: SubjectRef | null;

  // Stable for one reply: a repeat says nothing new.
  readonly key: string;
  readonly text: string;

  // true for the words that end the turn, false for words beside a tool use.
  readonly isFinal: boolean;
}

export type TurnEnd = Pick<TurnEnded, 'turnID' | 'outcome'> & {
  readonly threadID: string;
  readonly run: SubjectRef | null;
};

export type RequestEnd = Omit<RequestEnded, 'scopeID'> & {
  readonly threadID: string;
  readonly run: SubjectRef | null;
};

// What the feature does as its threads' turns go on. Each runs in the transaction that keeps what it
// tells of, as the feature, so a crash keeps both or neither.
export interface ThreadHooks<S extends Scope> {
  readonly setUp: (tx: ReadTx<S>, threadID: string) => Promise<ThreadSetUp>;

  // Returns the feature's own copies of the words, so forgetting one erases the thread's copy too.
  readonly replied?: (tx: WriteTx<S>, reply: Reply) => Promise<readonly SubjectRef[]>;
  readonly turnEnded?: (tx: WriteTx<S>, end: TurnEnd) => Promise<void>;

  // limit ends the turn before another request.
  readonly requestEnded?: (tx: WriteTx<S>, end: RequestEnd) => Promise<RequestVerdict>;
}

export interface ModelThreadsOptions<S extends Scope>
  extends ThreadHooks<S>, Pick<RunnerOptions<S>, 'kind' | 'slots' | 'woken'> {}

// What a feature does with the threads a model runs for it.
export interface ModelThreads extends OwnThreads {
  readonly eraseTranscript: (wired: WiredTx, threadID: string) => Promise<void>;

  // When the thread last finished a turn, or null while it is busy.
  readonly readIdleSinceMs: (wired: WiredRead, threadID: string) => Promise<number | null>;
}

// Words for the start of a turn. It may wait outside the store, and reads in short transactions.
export type ReadContext<S extends Scope> = (
  query: ContextQuery,
  context: Pick<PrepareContext<S>, 'read' | 'signal'>,
) => Promise<readonly ContextBlock[]>;
