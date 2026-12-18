import type {
  ActionResult,
  JsonObject,
  LateNotice,
  SubjectRef,
  UntypedCapability,
  UseLimit,
  WiredPort,
  WiredReadPort,
  WiredTx,
} from '@heynixie/kernel';

// Threads. Conversation supplies one; tasks supplies a pool. The loop reads, replies and ends turns.

export type ThreadAuthor = 'owner' | 'assistant' | 'sender';

// A part of the user's message that they pasted or dropped in, which holds someone else's words.
// Offsets count as a JavaScript string's do.
export interface PastedSpan {
  readonly start: number;
  readonly end: number;
  readonly source: 'pasted' | 'dropped';
}

export interface ThreadMessage {
  readonly messageID: string;
  readonly atMs: number;
  readonly from: ThreadAuthor;

  // The sender's name for a delivered message, such as a reminder's feature.
  readonly sender?: string;

  // The short ID the model reads and passes for the message, never its UUID.
  readonly shortID?: string;

  // The name of the device the owner's message came from, as it was when they sent it.
  readonly sessionLabel?: string;

  // The zone the owner's device was in, which the message's time shows in. Left out, or a zone the
  // runtime doesn't know, the time shows in the owner's own.
  readonly zone?: string;

  // The parts of the owner's text that they pasted or dropped in. The rest they typed.
  readonly pasted?: readonly PastedSpan[];

  // v1's system-message type for a delivered message, such as reminder or task-messages. The loop
  // shows a message without one as type message.
  readonly messageType?: string;

  // null when the message was forgotten or would not open.
  readonly text: string | null;

  // The files the message brought, by ID. Each reads as a marker, and a picture goes to the model too.
  readonly files?: readonly string[];

  // The pictures that whoever sent the message chose to show the model, by file ID.
  readonly pictures?: readonly string[];

  // The subject a transcript copy of the text copies, so forgetting the message erases the copy.
  readonly source: SubjectRef;

  // The marks of what the text shows the model, such as a skill's version, which the loop counts as
  // seen while the message stays in the model's window.
  readonly marks?: readonly string[];
}

export type ThreadRead =
  | { readonly kind: 'messages'; readonly messages: readonly ThreadMessage[] }
  | { readonly kind: 'unavailable'; readonly reason: string };

export interface ReplyItem {
  // Stable per reply: a repeat of the key delivers nothing new.
  readonly key: string;
  readonly text: string;

  // true for the text that ends the turn, false for progress text beside a call.
  readonly final: boolean;
}

export type TurnOutcome = 'finished' | 'interrupted' | 'failed' | 'limit';

export interface TurnEnded {
  readonly turnID: string;
  readonly outcome: TurnOutcome;

  // The scope the turn opened under, which can differ from the listed thread's once the turn
  // ends because the thread moved on, such as to a task's next run.
  readonly scopeID?: string;
}

// One model request's end, in the transaction that records it, so a restart never counts it twice.
export interface RequestEnded {
  readonly turnID: string;
  readonly requestID: string;

  // The clock when the loop recorded the request's start, just before sending it, so the thread
  // can price it at the rates quoted then.
  readonly startedAtMs: number;

  // turn for a request that answers the thread, compaction for one that writes its summary.
  readonly purpose: 'turn' | 'compaction';

  // true when the request ended with an answer, which counts as one model turn.
  readonly isAnswered: boolean;

  // null when the provider reported none.
  readonly usage: ModelUsage | null;

  // What answered, so the thread can price the usage; null for a request that failed.
  readonly source: AnswerMessage['source'] | null;

  // The scope the request's turn opened under, as on its turn end.
  readonly scopeID?: string;
}

// limit ends the turn with outcome limit before any further request. The answer already returned
// is kept and delivered; the calls it asked for do not run.
export type RequestVerdict = 'go-on' | 'limit';

export interface IdleWake {
  readonly afterMs: number;
  readonly renderText: (nowMs: number) => string;
}

export interface Thread {
  readonly threadID: string;

  // The thread acts through this capability; its cause holds the thread's reference.
  readonly capability: ToolHolder['capability'] & Pick<UntypedCapability, 'cause'>;

  // Messages after the one named, oldest first, at most limit of them. A read port, so polling the
  // thread writes nothing to the action log.
  readonly read: WiredReadPort<[afterMessageID: string | null, limit: number], ThreadRead>;

  // Set for a thread that the threads service keeps: the messages no turn has read, and the step that
  // reads them. Left out, the loop pages read after its own cursor.
  readonly inbox?: {
    readonly read: () => Promise<readonly ThreadMessage[]>;

    // What the thread heard and said before, for a transcript that opens again after a forget.
    readonly readPast: (
      afterMessageID: string | null,
      limit: number,
    ) => Promise<readonly ThreadMessage[]>;
    readonly take: (wired: WiredTx, messageIDs: readonly string[]) => Promise<void>;
  };

  // The receipt names the delivered message, which the transcript copy then copies. A thread that
  // waits returns declined({ kind: 'wait', reason }) from its port, so its writes roll back.
  readonly deliver: WiredPort<[item: ReplyItem], Received>;

  // The subject type of a receipt, so forgetting the delivered reply erases the transcript copy.
  readonly receiptType: SubjectRef['type'];

  // The thread's own system prompt; a thread that leaves it out uses the loop's.
  readonly system?: string;
  readonly canEndSilently?: boolean;
  readonly idleWake?: IdleWake;

  // Warns the model before compaction, as v1 warned only the conversation.
  readonly hasHeadsUp?: boolean;

  // Retries a transient model failure, such as a rate limit, with no limit, as v1's conversation did.
  // Left out, every failed or cut request counts toward the unanswered limit, as a v1 task's did.
  readonly keepsRetrying?: boolean;

  // How many model requests one turn may send, so a model that loops on tool calls stops. null sets
  // none, as v1's conversation had; left out, the loop's own setting holds, as for a v1 task.
  readonly requestLimit?: number | null;

  // What the thread's turns act for, such as a task's run, as a token. A turn opened under one
  // scope ends as interrupted once the thread lists another, so it never acts for the next one.
  readonly scopeID?: string;

  // Runs in the transaction that records the turn's end, after any final reply.
  readonly turnEnded?: WiredPort<[end: TurnEnded], void>;

  // Runs in the transaction that records each request's end, before the loop sends another.
  readonly requestEnded?: WiredPort<[end: RequestEnded], RequestVerdict>;
}

export interface ThreadPool {
  readonly name: string;
  readonly slots: number;

  // The threads to run now. A read port, so an idle poll writes nothing to the action log.
  readonly list: WiredReadPort<[], readonly Thread[]>;
}

// Context sources, such as memory and the skill catalog.

export interface ContextQuery {
  readonly threadID: string;
  readonly text: string;

  // Changes whenever a compaction drops earlier context, so a source resends what it gave before.
  readonly epoch: string;

  // Why the transcript the next request opens is new, so a source can give what only an opening
  // needs, or null while it goes on from an earlier request.
  readonly opened: 'first' | 'compaction' | 'renewal' | null;

  // How much the thread's model can hold, which a source may fit its blocks to.
  readonly contextWindow: number;

  // The sources of every block the model's next request still carries.
  readonly given: readonly SubjectRef[];

  // The marks of every block the model's next request still carries, so a source sends an item
  // once per epoch and again only at a new version.
  readonly givenMarks: readonly string[];

  // Runs an operation that the distribution lets a source run, for the thread and under its rules,
  // so a stopped run stops a source's reads too. The model never sees it as a tool.
  readonly act: ContextAct;
}

export type ContextAct = (operation: string, input: unknown) => Promise<ActionResult>;

export interface ContextBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly SubjectRef[];

  // One mark per item the block gave, as <namespace>:<id>@<version>, such as memory:k3f9@4. The
  // loop stores marks in the clear, so a mark holds an ID and a version, never words.
  readonly marks?: readonly string[];
}

export type ContextSource = (
  query: ContextQuery,
  signal: AbortSignal,
) => Promise<readonly ContextBlock[]>;

// Tool instructions. Every model surface asks the gate before an operation runs.

export interface GateQuery {
  readonly threadID: string;
  readonly operation: string;

  // The name the surface shows the model for the operation.
  readonly name: string;

  // The sources of every result the thread's model has received since its last compaction.
  readonly seen: readonly SubjectRef[];

  // The marks of every result the thread's next request still carries, so a gate knows what the
  // model holds apart from what a result copied words from.
  readonly seenMarks: readonly string[];
}

export type GateDecision =
  | { readonly kind: 'run' }
  | {
      readonly kind: 'stop';
      readonly text: string;
      readonly sources: readonly SubjectRef[];

      // The marks of the items the text delivers, as a tool result's marks. Required, so a gate
      // that delivers instructions can't leave the next use blocked until the model reads them.
      readonly marks: readonly string[];
    };

export type InstructionGate = (query: GateQuery, signal: AbortSignal) => Promise<GateDecision>;

// Delivery into a thread's inbox, in the sender's transaction. A receiver that waits returns
// declined({ kind: 'wait', reason }) from its port, so only the receiver's writes roll back.

// A file the sending feature stores and serves, such as a code run's output.
export interface DeliveredFile {
  readonly file: string;
  readonly name: string;
  readonly bytes: number;
  readonly mediaType: string;
}

export interface DeliveryItem {
  // Stable per item and sender: a repeat of the key delivers nothing new.
  readonly key: string;

  // May be blank when a file is set.
  readonly text: string;

  // The subject the text is copied from, so erasing it erases the copy too.
  readonly source: SubjectRef;
  readonly file?: DeliveredFile;

  // The marks of what the text shows, which the receiver hands on with the message it posts.
  readonly marks?: readonly string[];
}

export type Received =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

// A sender's port into the one receiver the distribution bound it to, such as the conversation.
export type Deliver = WiredPort<[item: DeliveryItem], Received>;

// The inbox of every thread one feature owns, such as each task's thread. The distribution routes
// a late notice to the inbox that owns the thread its resolver names.
export interface ThreadInbox {
  readonly owns: (threadID: string) => boolean;
  readonly deliver: WiredPort<[threadID: string, item: DeliveryItem], Received>;
}

// The thread a late notice goes to, or null when no thread should hear of it.
export type ResolveNoticeThread = WiredReadPort<[notice: LateNotice], string | null>;

// What features ask of whichever loop runs.

export interface WakeItem {
  readonly threadID: string;

  // Names the wake, such as the idle period it ends.
  readonly key: string;
  readonly text: string;
}

export interface AgentRuntime {
  readonly wake: WiredPort<[item: WakeItem], void>;

  // When the thread last finished a turn, or null while it is busy.
  readonly readIdleSinceMs: WiredReadPort<[threadID: string], number | null>;
  readonly eraseTranscript: WiredPort<[threadID: string], void>;
}

// The model's tool surface for one thread, built by the distribution from the thread's capability.

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;

  // true for a tool the model knows by name alone until a result loads it.
  readonly isDeferred?: true;
}

// What the model's thread brings to its tool list.
export interface ToolListing {
  // The deferred tools that a result still in the transcript loaded, by the model's names.
  readonly loaded: readonly string[];

  // false for a model that can't load a tool part way, which then gets every tool in full.
  readonly canLoad: boolean;
}

export interface ToolUse {
  readonly threadID: string;
  readonly toolUseID: string;
  readonly name: string;
  readonly input: unknown;
  readonly seen: readonly SubjectRef[];
  readonly seenMarks: readonly string[];

  // As the tool list the model answered had it. Left out, every tool is loaded.
  readonly listing?: ToolListing;
  readonly signal: AbortSignal;
}

export interface ToolOutcome {
  // The tool use's action result kind, or gated when the instruction gate stopped it.
  readonly kind: ActionResult['kind'] | 'gated' | 'interrupted';
  readonly text: string;
  readonly isError: boolean;

  // The subjects the text copies words from, so forgetting one erases the result.
  readonly sources: readonly SubjectRef[] | 'untraced';

  // true when only the assistant may read the words, such as a private note's.
  readonly isPrivate: boolean;

  // One mark per item the result delivers, in a context block's mark form, such as skills:k3f9@4.
  // The loop stores them with the result and gives them back while the next request carries it.
  readonly marks?: readonly string[];

  // The action whose result the text quotes, so the copy in the transcript expires with it.
  readonly actionID?: string;

  // The pictures the model sees with the words, by file ID. The loop keeps the IDs, and reads the
  // bytes for each request.
  readonly pictures?: readonly string[];

  // On a stopped use: false only when nothing of the action ran, so the use may run again. When it
  // is true or missing, work outside the store may have run.
  readonly hasBegun?: boolean;

  // true when a stop cut the use after it began, so nobody knows how much of it happened.
  readonly isCut?: true;

  // The deferred tools this result loads, for as long as it stays in the transcript.
  readonly loads?: readonly string[];
}

// One operation offered to the model as a tool of its own shape, such as each tool of an MCP server,
// or a mail tool without its account when the thread has only one.
export interface OfferedTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;

  // What the operation's input holds beside the model's arguments.
  readonly fixed: JsonObject;

  // The input field that takes the model's arguments. Left out, they join the fixed ones.
  readonly under?: string;
}

// The tools an operation stands for now, for work under these limits. Read again for each request.
export type OfferTools = (onlyUses: readonly UseLimit[]) => Promise<readonly OfferedTool[]>;

export interface ToolSurface {
  readonly specs: (listing?: ToolListing) => Promise<readonly ToolSpec[]>;
  readonly use: (use: ToolUse) => Promise<ToolOutcome>;
}

// What a surface needs of a thread: what it may do, and a way to do it. A thread that must act once
// across a crash passes its own actUnchecked, which adds the key.
export interface ToolHolder {
  readonly capability: Pick<UntypedCapability, 'actUnchecked' | 'list' | 'onlyUses'>;
}

export type ToolSurfaceFor<Holder extends ToolHolder = Thread> = (thread: Holder) => ToolSurface;

// The model provider. A provider streams deltas, then ends with exactly one answer or failure.

export type AnswerBlock =
  | { readonly type: 'text'; readonly text: string; readonly signature?: string }
  | {
      readonly type: 'reasoning';
      readonly text: string;
      readonly signature?: string;
      readonly isRedacted?: true;
    }
  | {
      readonly type: 'call';
      readonly id: string;
      readonly name: string;
      readonly input: JsonObject;
      readonly signature?: string;
    };

// source names what answered, because a provider sends reasoning back only to the same model.
export interface AnswerMessage {
  readonly role: 'assistant';
  readonly content: readonly AnswerBlock[];
  readonly source: { readonly provider: string; readonly api: string; readonly model: string };
}

// A picture that goes to the model after the message's words.
export interface ModelPicture {
  // The line that names it, right before it. A tool's own result has none.
  readonly marker?: string;
  readonly mediaType: string;

  // The bytes in base64.
  readonly data: string;
}

export type ModelMessage =
  | {
      readonly role: 'user';
      readonly text: string;
      readonly pictures?: readonly ModelPicture[];
    }
  | AnswerMessage
  | {
      readonly role: 'result';
      readonly callID: string;
      readonly name: string;
      readonly isError: boolean;
      readonly text: string;
      readonly pictures?: readonly ModelPicture[];
      readonly loads?: readonly string[];
    };

export interface ModelRequest {
  // Stable for one transcript, so a provider can key its prompt cache on it.
  readonly cacheKey: string;
  readonly system: string;
  readonly tools: readonly ToolSpec[];
  readonly messages: readonly ModelMessage[];

  // The most the answer may hold, for a request that needs only a line.
  readonly maxTokens?: number;
}

export type Stop = 'end' | 'calls' | 'output_cap' | 'refusal';

export interface ModelUsage {
  readonly inputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly outputTokens: number;
}

export type FailureKind =
  | 'overflow'
  | 'invalid_request'
  | 'auth'
  | 'billing'
  | 'quota'
  | 'account'
  | 'model_not_found'
  | 'rate_limit'
  | 'overloaded'
  | 'server_error'

  // The sandbox that runs the request failed, such as a memory kill, so the model never answered.
  | 'guest'
  | 'unknown';

export type ModelEvent =
  | { readonly kind: 'text-delta'; readonly text: string }
  | { readonly kind: 'reasoning-delta'; readonly text: string }
  | {
      readonly kind: 'answer';
      readonly message: AnswerMessage;
      readonly stop: Stop;
      readonly usage?: ModelUsage;
    }
  | {
      readonly kind: 'failed';
      readonly error: FailureKind;
      readonly detail: string;
      readonly usage?: ModelUsage;
    };

export interface ModelProvider {
  readonly stream: (request: ModelRequest, signal: AbortSignal) => AsyncIterable<ModelEvent>;
}

export interface ModelTakes {
  readonly contextWindow: number;

  // The most pictures one request carries, or null for a model that sees none.
  readonly images: { readonly count: number; readonly bytes: number } | null;
  readonly canLoadTools: boolean;
}

// Sends one request out with the profile's credential on it, and gives back the answer. It is the
// only way out that a harness has, and the harness never sees the credential.
export type SendOut = (url: string, init: RequestInit) => Promise<Response>;

// One adapter per harness. A model API is a setting of the harness, so the profile is its own.
export type Harness<Profile> = (profile: Profile, send: SendOut) => ModelProvider;
