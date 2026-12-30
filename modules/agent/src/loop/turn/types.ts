import type {
  Clock,
  JsonObject,
  ShortIDs,
  SubjectRef,
  WiredRead,
  WiredTx,
  WorkerContext,
} from '@heynixie/kernel';
import type { ReservedReply } from '@heynixie/threads';
import type {
  ContextBlock,
  ContextQuery,
  ContextSource,
  IdleWake,
  ModelChoice,
  PictureLimit,
  RequestEnded,
  RequestVerdict,
  ThreadFiles,
  ThreadMessage,
  ToolList,
  ToolOutcome,
  ToolSpec,
  ToolUse,
  ToolsAsk,
  TurnEnded,
} from '../../types.ts';
import type { KeptAction } from '../render/render-task-state.ts';
import type { GuestHolder } from '../service/create-guest-holder.ts';
import type { LoopRecord } from '../state/types.ts';
import type {
  LiveToolResult,
  LoopModel,
  LoopScope,
  LoopSettings,
  ModelRetry,
  ModelWait,
  OpenedTranscript,
  WriteUpdate,
} from '../types.ts';
import type { SentRequest } from './run-model-request.ts';

export type Opened =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export type OpenedPayloads = ReadonlyMap<string, Opened>;

export interface TurnAudience {
  readonly membershipIDs: readonly string[];
  readonly membershipVersion?: number;

  // The agents that take part beside the thread's own.
  readonly otherAgents?: readonly OtherAgent[];
}

export interface OtherAgent extends JsonObject {
  readonly id: string;
  readonly name: string;
}

// What every request of a transcript sends ahead of its messages.
export interface SentDefinitions {
  readonly system: string;
  readonly tools: readonly ToolSpec[];
  readonly versions?: readonly PromptSourceVersion[];
  readonly persona?: string | null;
}

interface PromptSourceVersion {
  readonly prompt: string;
  readonly itemID: string | null;
  readonly version: number;
}

// A thread's prompt and tools as they are now.
export interface Definitions extends ToolList {
  readonly system: string;

  // The part of the prompt that says who the model is, or null for a thread whose feature names none.
  readonly persona: string | null;
  readonly versions?: readonly PromptSourceVersion[];
}

export interface LoopRuntime {
  readonly actorID?: string;

  // Read before each step of an open turn, outside any transaction, with the choice that the turn's
  // newest request went out on, or null before the first. A wait leaves the turn waiting.
  readonly readModel: (inTurn: ModelChoice | null) => Promise<LoopModel | ModelWait>;

  // The sandbox that the step's requests run in.
  readonly guests: Pick<GuestHolder, 'giveUp' | 'close'>;

  // The thread's prompt and tools now, read outside any transaction.
  readonly readDefinitions: (asked: Omit<ToolsAsk, 'wired'>) => Promise<Definitions>;
  readonly context: readonly ContextSource[];

  // null for a distribution that keeps no files, whose model sees markers alone.
  readonly files: ThreadFiles | null;
  readonly liveToolResults?: {
    readonly keepInput: (
      toolName: string,
      input: JsonObject,
      newID: () => string,
    ) => JsonObject | null;
    readonly has: (toolName: string) => boolean;
    readonly read: (
      toolName: string,
      toolUseKey: string,
      actionID: string,
    ) => Promise<LiveToolResult | null>;
    readonly newFence: () => string;
  };
  readonly readShortID: ShortIDs['readShortID'];

  // The limit of the thread's kind on the pictures of one request, or null for none beside the model's.
  readonly threadPictureLimit: PictureLimit | null;

  // How a context source acts for the thread, through a capability of its own.
  readonly actForContext: (signal: AbortSignal) => ContextQuery['act'];
  readonly onUpdate: WriteUpdate;

  // Hears each request's end in the transaction that records it, whatever the thread itself does.
  // It never throws.
  readonly hearPriced: (wired: WiredTx, end: RequestEnded) => Promise<void>;

  // Hears of a transcript in the transaction that opens it. It never throws.
  readonly hearOpened: (
    wired: WiredTx,
    opened: Pick<OpenedTranscript, 'opened' | 'endedID'>,
  ) => Promise<void>;

  // The feature's own words that ask for a summary of about so many words, or null for the loop's.
  readonly readCompactionBody: (words: number) => Promise<string | null>;
  readonly sleep: Clock['sleep'];
  readonly settings: LoopSettings;

  // The zone the step read as it began, in which each time reaches the model.
  readonly timeZone: string;

  readonly ownerName: string;
  readonly agentName?: string;

  // The abort of what each thread waits on outside, such as a request, so an interrupt can cut it.
  readonly active: Map<string, AbortController>;
}

// What the context sources gave a turn, with the messages it was read for.
export interface TurnContext {
  readonly inputs: readonly LoopRecord[];
  readonly blocks: readonly ContextBlock[];
  readonly quotes: readonly SubjectRef[];
}

// A turn under way when nixie begins to stop goes on until its signal aborts, so it hears no closing.
export type WorkContext = Omit<WorkerContext<LoopScope>, 'closing' | 'network'>;

// A message no step has taken yet.
export interface UnreadMessage extends ThreadMessage {
  // The earliest time it may start a step, or null when it starts none.
  readonly wakesAtMs: number | null;
  readonly wakeLimitReached?: true;

  // Its place in the log.
  readonly seq: number;

  // The user wrote it themselves, so they know what became of it in a pause.
  readonly isFromUser: boolean;

  // Nothing joins it in the request that reads it, as nothing joins a task's brief.
  readonly endsBatch: boolean;
}

// What one tool use under a key came to.
export interface KeyedUse {
  readonly outcome: ToolOutcome;

  // A crash or an interrupt cut the action, so nobody knows whether it ran.
  readonly isCut: boolean;

  // The short ID of the question that the user was asked first, or null when none was.
  readonly questionShortID: string | null;
}

// What a step of the threads service gives the loop.
export interface ThreadStep {
  // The user ended the turn that this step ran. The step hears one interrupt, so it opens no other
  // turn: the next step does, and can be interrupted afresh.
  readonly isInterrupted: () => boolean;

  readonly readUnread: () => Promise<readonly UnreadMessage[]>;
  readonly readPast: (
    afterMessageID: string | null,
    limit: number,
  ) => Promise<readonly ThreadMessage[]>;

  // Marks messages as read, in the caller's transaction.
  readonly take: (wired: WiredTx, messages: readonly UnreadMessage[]) => Promise<void>;

  // Runs a tool use under its ID, which acts once: a repeat returns what the first try became. An
  // interrupt ends the wait: null before the action began, and cut while it ran. A use that may have
  // gone out before a restore reads as cut too. askedSeq is where the log holds the use's answer.
  readonly runKeyed: (
    use: ToolUse,
    askedSeq: number,
    interrupted: AbortSignal,
  ) => Promise<KeyedUse | null>;

  // What a use under its ID became, or null when none began. It never acts.
  readonly readKeyed: (use: ToolUse) => Promise<KeyedUse | null>;

  // What the action under the key stands at now, by the tool's name, or null when none began.
  readonly readKept: (
    key: string,
    toolName: string,
  ) => Promise<Omit<KeptAction, 'questionShortID'> | null>;

  // What the thread's news is told from.
  readonly start: ProcessStart;

  // The thread is there for good, so its model hears of restarts, of turns that were retried and of
  // the time between its turns. A thread that works for a run hears only what held it.
  readonly isLasting: boolean;

  readonly openedAtMs: number;

  // What a pause of all of nixie leaves the thread to do: true for all its work, and null for nothing.
  readonly runsWhileHeld: true | null;

  // By thread, kept for as long as the process runs.
  readonly knownTurns: Map<string, KnownTurn>;

  // The records of each lasting thread as its last step read them, so the next one reads what came
  // since. A thread that works for a run is short, and keeps none.
  readonly knownRecords: Map<string, readonly LoopRecord[]>;
}

// The start of the process that runs the thread, for what it tells the model of itself.
export interface ProcessStart {
  readonly atMs: number;
  readonly version: string;
  readonly outage: Outage | null;
}

// A stretch in which nixie was down or held.
export interface Outage {
  readonly fromMs: number;
  readonly toMs: number;
}

export type AnsweredRequest = Extract<SentRequest, { readonly kind: 'answer' }>;

// What this process knows of a thread's open turn, which no record holds.
export interface KnownTurn {
  readonly turnID: string;

  // A restart cut the turn, and the model has yet to read where its actions stand.
  isCut: boolean;

  // Whether nixie has looked for a restore that cut the turn, which only a start can bring.
  hasLookedForRestore: boolean;

  // The answer that a hook of the feature refused, so its next try commits it and asks for no other.
  unkept: AnsweredRequest | null;

  // Why and when the turn tries its model again, at 0 for a wait that began before a restart, or null
  // while it doesn't wait.
  retry: ModelRetry | null;

  // What the turn waits for before it can reach its model, or null while it waits for nothing.
  waitsFor: ModelWait | null;
}

// One thread as the loop reads and answers it, for one step.
export interface LoopThread {
  readonly threadID: string;

  // What each action of the thread comes from.
  readonly cause: readonly SubjectRef[];
  readonly step: ThreadStep;

  // Wakes the thread once it has sat idle. The turn that a wake opens may end with nothing said.
  readonly idleWake?: IdleWake;

  // The run that the thread's turns work for, as a token. A turn opened under one ends as interrupted
  // once the thread works for another, so it never acts for the next one.
  readonly scopeID?: string;

  readonly readAudience?: (wired: WiredRead) => Promise<TurnAudience | null>;

  readonly reserveReply: (wired: WiredTx) => Promise<ReservedReply>;

  // Says a reply on the thread, in the caller's transaction, and returns the ID of its message.
  readonly say: (wired: WiredTx, reply: LoopReply) => Promise<string>;

  // Runs in the transaction that records the turn's end, after any final reply.
  readonly turnEnded?: (wired: WiredTx, end: TurnEnded) => Promise<void>;

  // Runs in the transaction that records each request's end, before the loop sends another.
  readonly requestEnded?: (wired: WiredTx, end: RequestEnded) => Promise<RequestVerdict>;
}

interface LoopReply {
  readonly reservation: ReservedReply;
  readonly model: string;
  readonly audienceMembershipIDs?: readonly string[];

  // Stable per reply.
  readonly key: string;
  readonly text: string;

  // true for the text that ends the turn, false for progress text beside a tool use.
  readonly isFinal: boolean;
}

// The runtime as one step sees it: the thread's model, when it has one, and its context window in
// the settings.
export interface StepRuntime extends LoopRuntime {
  readonly model: LoopModel | null;

  // The pictures that one request carries, or null for a model that sees none.
  readonly pictureLimit: PictureLimit | null;
}

// One step's view: the work's context, the loop's ports, the thread with its tools, and its
// records as the step read them.

export interface StepRun {
  readonly ctx: WorkContext;
  readonly runtime: StepRuntime;
  readonly thread: LoopThread;

  // The thread's prompt and tools now, read once for the step.
  readonly readDefinitions: () => Promise<Definitions>;

  // The thread's current transcript, which starts at its newest fresh start.
  readonly records: readonly LoopRecord[];

  // Every record of the thread.
  readonly allRecords: readonly LoopRecord[];

  // The open turn takes no more messages before its next request. The request keeps it, so what waits as
  // it goes out opens the next turn, after a restart too.
  readonly isTurnFull: boolean;
}

// continue: run the next step now. wait: end the work until a commit or the thread's next due time.
// recheck: end the work and look again after the back-off, since neither may come.
export type Moved =
  | 'continue'
  | 'wait'
  | 'recheck'

  // The rules refuse the place of the step's model, so nothing was sent.
  | { readonly blockedBy: ModelWait };
