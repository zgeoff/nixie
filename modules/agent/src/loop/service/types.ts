import type {
  FeatureNetwork,
  ForgetResult,
  Listing,
  Reach,
  ReadTx,
  Scope,
  Service,
  ServiceContext,
  SubjectRef,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { Message, OwnThreads, RunnerOptions } from '@heynixie/threads';
import type { AGENT_SERVICE } from '../../constants.ts';
import type {
  ContextSource,
  GuestUse,
  Harness,
  IdleWake,
  RequestEnded,
  RequestVerdict,
  SendOut,
  ThreadMessage,
  ToolSurfaceFor,
  TurnEnded,
  TurnFailure,
} from '../../types.ts';
import type { Outage, WaitingModel } from '../turn/types.ts';
import type { LoopFeature, LoopModel, ModelRetry, ModelWait, WriteUpdate } from '../types.ts';

// The thread that reads a message.
export interface MessageReader {
  readonly threadID: string;

  // The operation behind a late result, whether or not this thread may run it. null once no
  // installed feature has it.
  readonly findOperation: (operation: string) => Listing | null;
}

// What the words and the tools read of the host once it starts.
export type SurfaceHost = Pick<ServiceContext, 'shortIDs' | 'findOperation'>;

// What the model reads and does through, such as the regular tools.
export interface AgentSurface {
  // The tools of one of the feature's threads, read as each step begins.
  readonly readTools: (wired: WiredRead, threadID: string) => Promise<ToolSurfaceFor>;

  // Words a message as the model reads it. One with nothing left to read has null text, and one the
  // thread itself said is from the assistant.
  readonly wordMessage: (message: Message, reader: MessageReader) => Promise<ThreadMessage>;
}

// What a thread's requests go out on now.
export interface ChosenModel<Profile> extends Pick<
  LoopModel,
  'model' | 'contextWindow' | 'isCurrent'
> {
  readonly profile: Profile;

  // Where the model is. A request goes out only while the rules allow each place.
  readonly reaches: readonly Reach[];

  // Sends on the network of the request, with the profile's credential added.
  readonly send: (network: FeatureNetwork, ...sent: Parameters<SendOut>) => Promise<Response>;
}

export interface AgentOptions<Profile> {
  readonly harness: Harness<Profile>;

  // Left out, the harness has no sandbox to open, as one that answers from a script needs none.
  readonly guest?: GuestUse;

  // The model for one of the feature's threads now, or what its turn waits for. null leaves the turn
  // waiting with no reason told, such as until the user sets one up.
  readonly readModel: (
    wired: WiredRead,
    feature: string,
    threadID: string,
  ) => Promise<ChosenModel<Profile> | WaitingModel | null>;
  readonly buildSurface: (host: SurfaceHost) => AgentSurface;

  // The context sources one of the feature's threads reads, such as memory.
  readonly readContext: (
    wired: WiredRead,
    feature: string,
    threadID: string,
  ) => Promise<readonly ContextSource[]>;

  // The operations a context source may run for a thread. The model never sees one as a tool.
  readonly contextOperations?: readonly string[];

  // The user's IANA zone, such as Australia/Sydney, in which each time reaches the model.
  readonly zone: string;

  // The name the user's messages show as their sender.
  readonly ownerName: string;
  readonly onUpdate?: WriteUpdate;

  // The version of nixie that runs now, which the model reads of once it changes.
  readonly appVersion: string;

  // The outage that ended as nixie came back, or null when none did.
  readonly outage: Outage | null;
}

export interface AgentService extends Service<typeof AGENT_SERVICE, LoopFeature> {
  readonly owner: LoopFeature;

  // The thread's open turn, which runs or waits to go on, or null when none is open.
  readonly readOpenTurnID: (threadID: string) => Promise<string | null>;

  // Why the thread's turn waits to try its model again, and when it does, or null when it doesn't.
  readonly readRetry: (threadID: string) => Promise<ModelRetry | null>;

  // What the thread's open turn waits for before it can reach its model, or null.
  readonly readModelWait: (threadID: string) => ModelWait | null;
}

// What the model said to the thread, in the transaction that keeps it.
export interface ModelReply {
  readonly threadID: string;
  readonly run: SubjectRef | null;

  // Stable for one reply.
  readonly key: string;
  readonly text: string;

  // true for the words that end the turn, false for words beside a tool use.
  readonly isFinal: boolean;
}

export interface ModelTurnEnd extends Pick<TurnEnded, 'turnID' | 'outcome'> {
  readonly threadID: string;
  readonly run: SubjectRef | null;

  // Why the turn failed, or null for any other end. The thread itself says nothing of it, so the
  // feature tells whoever reads the thread.
  readonly failure: TurnFailure | null;
}

export interface ModelRequestEnd extends Omit<RequestEnded, 'scopeID'> {
  readonly threadID: string;
  readonly run: SubjectRef | null;
}

// How a model runs a feature's threads. Each hook runs in the transaction that keeps what it tells
// of, as the feature, so a crash keeps both or neither.
export interface ModelThreadsOptions<S extends Scope> extends Pick<
  RunnerOptions<S>,
  'slots' | 'onWoken' | 'runsWhileHeld'
> {
  // The system prompt, read as each turn begins. A transcript keeps the one it opened with, and a changed
  // one opens the next transcript.
  readonly renderSystem: (tx: ReadTx<S>, threadID: string) => Promise<string>;

  // Wakes a thread that sat idle, whose turn may then end with nothing said.
  readonly idleWake?: IdleWake;

  // Returns the feature's own copies of the words, so forgetting one erases the thread's copy too.
  readonly onReplied?: (tx: WriteTx<S>, reply: ModelReply) => Promise<readonly SubjectRef[]>;
  readonly onTurnEnded?: (tx: WriteTx<S>, end: ModelTurnEnd) => Promise<void>;

  // limit ends the turn before another request.
  readonly onRequestEnded?: (tx: WriteTx<S>, end: ModelRequestEnd) => Promise<RequestVerdict>;
}

// What a feature does with the threads a model runs for it.
export interface ModelThreads extends OwnThreads {
  // Erases what the model read and said on the thread, as forgetting a task does.
  readonly eraseTranscript: (wired: WiredTx, threadID: string) => Promise<ForgetResult>;

  // The thread's next turn knows nothing of what came before. The old transcript still reads, and a
  // forget still erases it.
  readonly startFresh: (wired: WiredTx, threadID: string) => Promise<void>;

  // Whether the thread's last turn was interrupted, and none has opened since. A message that waits
  // opens the next one.
  readonly probeInterrupted: (wired: WiredRead, threadID: string) => Promise<boolean>;
}
