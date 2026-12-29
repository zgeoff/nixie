import type {
  FeatureNetwork,
  ForgetResult,
  HealthCheck,
  InstalledUse,
  Reach,
  ReadTx,
  Scope,
  Service,
  SubjectRef,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { Message, OwnThreads, Recent, RunnerOptions } from '@heynixie/threads';
import type { AGENT_SERVICE } from '../../constants.ts';
import type {
  AgentSurface,
  OpenedSurfaces,
  SurfaceOptions,
  ToolListOptions,
  WordsHost,
} from '../../surfaces/types.ts';
import type {
  ContextSource,
  GuestUse,
  Harness,
  IdleWake,
  ModelChoice,
  PictureLimit,
  PricedRequest,
  RequestEnded,
  RequestVerdict,
  SendOut,
  ThreadFiles,
  ToolStep,
  ToolSurface,
  TurnEnded,
  TurnFailure,
} from '../../types.ts';
import type { ModelWords } from '../../words/types.ts';
import type { Definitions, Outage, TurnAudience } from '../turn/types.ts';
import type {
  HookTransactions,
  LiveToolResults,
  LoopFeature,
  LoopModel,
  LoopOptions,
  ModelRetry,
  ModelWait,
  OpenedTranscript,
  SentCopy,
  TurnState,
  WriteUpdate,
} from '../types.ts';
import type { AgentReads } from './create-agent-reads.ts';

// What a request goes out on now.
export interface ChosenModel<Profile> extends Pick<
  LoopModel,
  'kind' | 'provider' | 'choice' | 'model' | 'contextWindow' | 'connectedSeq'
> {
  readonly profile: Profile;

  // Whether nixie knows what the model costs.
  readonly isPriced: boolean;

  // The most pictures one request takes, and their bytes in all. Left out, the agent's own limits.
  // null: the model sees none.
  readonly pictures?: PictureLimit | null;

  // Whether the model can take a tool after the first request of a transcript. true when left out.
  readonly canLoadTools?: boolean;

  // Where the model is. A request goes out only while the rules allow each place.
  readonly reaches: readonly Reach[];

  // The feature that holds the credential. The network opens in its name, so the action that connected
  // the provider can cover the place. The thread's own feature when left out.
  readonly owner?: string;

  // Sends on the network of the request, with the profile's credential added.
  readonly send: (network: FeatureNetwork, ...sent: Parameters<SendOut>) => Promise<Response>;
}

// Whose request a model is read for.
export interface ModelReader {
  readonly feature: string;
  readonly threadID: string;

  // The choice that the turn under way went out on, which it keeps. Left out before a turn's first
  // request, and once the turn waits.
  readonly inTurn?: ModelChoice;
}

interface SecretScan {
  readonly isAddress?: boolean;
}

// What the agent needs of whoever knows the models, in one value.
export interface AgentModel<Profile> {
  // The model for one of the feature's threads now, or what its turn waits for.
  readonly readModel: (
    wired: WiredRead,
    asked: ModelReader,
  ) => Promise<ChosenModel<Profile> | ModelWait>;

  // The subjects whose events can end a wait for a model, such as a provider that the user connects or
  // a rule. Each turn that waits looks again as soon as one is written, and each minute besides.
  readonly wakesOn?: readonly string[];

  // Hears each request's end once, in the transaction that records it. When it throws, its own writes
  // are undone and the record is kept.
  readonly onRequestPriced?: (wired: WiredTx, end: PricedRequest) => Promise<void>;

  // Gets each request of a thread before its bytes leave, and never an ask. The request leaves even
  // when it throws.
  readonly onRequestSent?: (sent: SentCopy, transactions: HookTransactions) => Promise<void>;

  // What the features' asks run on. Left out, each ask answers that it has no model.
  readonly asks?: {
    // null when the role has no model, or its model waits for the user.
    readonly readModel: (
      wired: WiredRead,
      feature: string,
      role: string,
    ) => Promise<ChosenModel<Profile> | null>;

    // How many run at once. 4 when left out.
    readonly atOnce?: number;
  };
}

// What the agent needs of whoever knows the secrets.
interface AgentScrubber {
  // Cuts out every secret nixie knows.
  readonly scrubText: (text: string) => string;

  // Finds one.
  readonly scanText: (text: string, options: SecretScan) => { readonly rule: string } | null;
}

// What the loop itself runs on.
export interface LoopServiceOptions<Profile> {
  // null runs no model, and each turn waits for one.
  readonly harness: Harness<Profile> | null;

  // Left out, the harness has no sandbox to open, as one that answers from a script needs none.
  readonly guest?: GuestUse;

  readonly model: AgentModel<Profile>;
  readonly scrubber: AgentScrubber;

  // The thread whose failing turns the health check tells of, which is the conversation.
  readonly watchedThreadID: string;

  // Hears of each transcript that a thread opens, and of one that was erased, in the transaction that
  // does it. When it throws, its own writes are undone and the record is kept.
  readonly onTranscriptOpened?: (wired: WiredTx, opened: OpenedTranscript) => Promise<void>;

  // What the deployment sets of how a turn works. Each one left out has its usual value.
  readonly loop?: LoopOptions;

  // A request fails once its model has sent nothing for this long. 15 minutes when left out.
  readonly silentAfterMs?: number;

  // Where the files that a message or a result names are read. Left out, the model sees markers alone.
  readonly files?: ThreadFiles;

  readonly pickLiveToolResults?: () => LiveToolResults | undefined;

  // The pictures that one request of a feature's threads carries, by the feature's name, where that is
  // fewer than the model takes.
  readonly pictureLimits?: Readonly<Record<string, PictureLimit>>;

  // The context sources one of the feature's threads reads, such as memory.
  readonly readContext: (
    wired: WiredRead,
    feature: string,
    threadID: string,
  ) => Promise<readonly ContextSource[]>;

  // The operations a context source may run for a thread, asked at each step. The model never sees one
  // as a tool.
  readonly listContextOperations?: () => readonly string[];

  // How IDs, times and files reach the model, which each other surface shares.
  readonly words: ModelWords;

  // The name the user's messages show as their sender.
  readonly ownerName: string;
  readonly onUpdate?: WriteUpdate;

  // The version of nixie that runs now, which the model reads of once it changes.
  readonly appVersion: string;

  // The outage that ended as nixie came back, or null when none did.
  readonly outage: Outage | null;

  // Why nixie can't start with these uses, or null.
  readonly findUsesIssue?: (uses: readonly InstalledUse[]) => string | null;

  // Opens what the threads read and act through, as nixie starts.
  readonly openSurfaces: (host: WordsHost, uses: readonly InstalledUse[]) => OpenedSurfaces;
}

export interface AgentOptions<Profile>
  extends Omit<LoopServiceOptions<Profile>, 'findUsesIssue' | 'openSurfaces'>, SurfaceOptions {
  // The ways its models use the operations, such as the regular tools. Each stands by itself, so a line
  // taken out is a surface that is gone.
  readonly surfaces: readonly AgentSurface[];
}

export interface AgentService extends Service<typeof AGENT_SERVICE, LoopFeature>, AgentReads {
  readonly owner: LoopFeature;
  readonly eraseTranscript: (
    wired: WiredTx,
    feature: string,
    threadID: string,
  ) => Promise<ForgetResult>;

  // Not ready once a turn of the conversation gives up, or at the first credential a provider refuses,
  // until the model answers again.
  readonly healthCheck: HealthCheck;

  // The thread's open turn, which runs or waits to go on, or null when none is open.
  readonly readOpenTurnID: (threadID: string) => Promise<string | null>;

  // Why the thread's turn waits to try its model again, and when it does, or null when it doesn't.
  readonly readRetry: (threadID: string) => Promise<ModelRetry | null>;

  // What the thread's open turn waits for before it can reach its model, or null.
  readonly readModelWait: (threadID: string) => ModelWait | null;

  // The tools of one step for a feature that runs a model of its own, such as on a phone call, with
  // the same instruction gate and words as any turn's.
  readonly openTools: (step: ToolStep, options?: ToolListOptions) => ToolSurface;

  // What a new wait of the thread just missed, in the words that its message would have there. A read
  // that fails gives a sentence that says so, because the wait it came with stands either way.
  readonly wordMessage: (
    wired: WiredRead,
    recent: Recent,
    threadID: string,
  ) => Promise<string | null>;

  // A message in words for the user's own pages, as the thread's model reads it, or null when nothing
  // is left to read.
  readonly wordForUser: (
    wired: WiredRead,
    message: Message,
    threadID: string,
  ) => Promise<string | null>;
}

// What the model said to the thread, in the transaction that keeps it.
export interface ModelReply {
  readonly threadID: string;
  readonly messageID: string;
  readonly run: SubjectRef | null;
  readonly audienceMembershipIDs?: readonly string[];

  readonly model: string;

  // Stable for one reply.
  readonly key: string;
  readonly text: string;

  // true for the words that end the turn, false for words beside a tool use.
  readonly isFinal: boolean;
}

export interface ModelTurnEnd extends Pick<TurnEnded, 'turnID' | 'outcome' | 'interruptedBy'> {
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

export interface SummaryTarget {
  readonly words: number;
}

interface PromptContext {
  readonly tools: Definitions['loaded'];
  readonly capability: ToolStep['capability'];
  readonly audienceAgentIDs: readonly string[] | undefined;
}

// How a model runs a feature's threads. Each hook runs in the transaction that keeps what it tells
// of, as the feature, so a crash keeps both or neither.
export interface ModelThreadsOptions<S extends Scope> extends Pick<
  RunnerOptions<S>,
  'slots' | 'userSlots' | 'onWoken' | 'runsWhileHeld'
> {
  // The system prompt, read as each turn begins. A transcript keeps the one it opened with, and a changed
  // one opens the next transcript.
  readonly renderSystem: (tx: ReadTx<S>, threadID: string) => Promise<string>;
  readonly readPrompt?: (
    tx: ReadTx<S>,
    inboxID: string,
    context: PromptContext,
  ) => Promise<Pick<Definitions, 'system' | 'versions'> & Partial<Pick<Definitions, 'persona'>>>;

  // The part of the system prompt that says who the model is, so a restart can tell the thread that this
  // part changed. Left out, the thread hears of no such change.
  readonly readPersona?: (tx: ReadTx<S>, threadID: string) => Promise<string>;

  // The instruction for a summary of the requested length.
  readonly renderCompaction?: (
    tx: ReadTx<S>,
    threadID: string,
    summary: SummaryTarget,
  ) => Promise<string>;

  // Wakes a thread that sat idle, whose turn may then end with nothing said.
  readonly idleWake?: IdleWake & { readonly threadID?: string };

  // Reads the membership IDs shown to a turn as it opens.
  readonly readAudience?: (wired: WiredRead, inboxID: string) => Promise<TurnAudience | null>;

  readonly onReplied?: (tx: WriteTx<S>, reply: ModelReply) => Promise<void>;
  readonly onTurnEnded?: (tx: WriteTx<S>, end: ModelTurnEnd) => Promise<void>;

  // limit ends the turn before another request.
  readonly onRequestEnded?: (tx: WriteTx<S>, end: ModelRequestEnd) => Promise<RequestVerdict>;
}

// What a feature does with the threads a model runs for it.
export interface ModelThreads extends OwnThreads {
  // Ends an open draft after a waking post while leaving any tool in progress.
  readonly interruptDraft: (wired: WiredTx, inboxID: string, post: SubjectRef) => Promise<void>;

  // Records the last turn's end when its cause has been stopped in the same transaction.
  readonly stopTurn: (wired: WiredTx, inboxID: string) => Promise<void>;

  // Erases what the model read and said on the thread.
  readonly eraseTranscript: (wired: WiredTx, threadID: string) => Promise<ForgetResult>;

  // Starts a new context without erasing the earlier transcript.
  readonly startFresh: (wired: WiredTx, threadID: string) => Promise<void>;

  // Where the thread's newest turn stands, or null before its first. A message that waits opens the
  // next one.
  readonly readTurnState: (wired: WiredRead, threadID: string) => Promise<TurnState | null>;
}
