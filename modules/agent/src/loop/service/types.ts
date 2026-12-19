import type { ReadTx, Scope, SubjectRef, WiredTx, WriteTx } from '@heynixie/kernel';
import type { OwnThreads, RunnerOptions } from '@heynixie/threads';
import type { IdleWake, RequestEnded, RequestVerdict, TurnEnded } from '../../types.ts';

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
  // The system prompt, read as each step begins.
  readonly system: (tx: ReadTx<S>, threadID: string) => Promise<string>;

  // Returns the feature's own copies of the words, so forgetting one erases the thread's copy too.
  readonly replied?: (tx: WriteTx<S>, reply: Reply) => Promise<readonly SubjectRef[]>;
  readonly turnEnded?: (tx: WriteTx<S>, end: TurnEnd) => Promise<void>;

  // limit ends the turn before another request.
  readonly requestEnded?: (tx: WriteTx<S>, end: RequestEnd) => Promise<RequestVerdict>;
}

export interface ModelThreadsOptions<S extends Scope>
  extends ThreadHooks<S>, Pick<RunnerOptions<S>, 'slots'> {
  // Wakes a thread that nothing else has, which may then end its turn with nothing said.
  readonly idleWake?: IdleWake;
}

// What a feature does with the threads a model runs for it.
export interface ModelThreads extends OwnThreads {
  readonly eraseTranscript: (wired: WiredTx, threadID: string) => Promise<void>;

  // The thread's next turn knows nothing of what it heard and said before. That stays in the thread's
  // transcript, where the user still reads it and a forget still erases it.
  readonly startFresh: (wired: WiredTx, threadID: string) => Promise<void>;
}
