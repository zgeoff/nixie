import type {
  ActionResult,
  JsonObject,
  SubjectRef,
  WiredRead,
  WiredTx,
  serviceUseMark,
} from '@heynixie/kernel';
import type { Guest } from '@heynixie/sandbox';
import type { OverLimit, PastedSpan, Step } from '@heynixie/threads';
import type { DamagedFile } from './words/types.ts';

// Threads, as the model reads them and as a feature hears of their turns.

export type ThreadAuthor = 'owner' | 'assistant' | 'sender';

// The part of a picture to show, in shares of its width and height from 0 to 1.
export interface PictureRegion {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

// A stored file by its full ID. region is the part of a picture to show, enlarged.
export interface FileRef {
  readonly fileID: string;
  readonly region?: PictureRegion;
}

export interface ThreadMessage {
  readonly messageID: string;
  readonly atMs: number;
  readonly from: ThreadAuthor;

  // The sender's name for a delivered message, such as a reminder's feature.
  readonly sender?: string;

  // The short ID the model reads and passes for the message, never its UUID.
  readonly shortID?: string;

  // The type of a delivered message, such as reminder or task-messages. The loop shows a message
  // without one as type message.
  readonly messageType?: string;

  // null when the message was forgotten or would not open.
  readonly text: string | null;

  // The parts of the text that the user pasted or dropped in, which the loop marks as not their own
  // words. Give none for a text that isn't word for word what they wrote.
  readonly pasted?: readonly PastedSpan[];

  // The files that came with the words. The loop marks each as not the user's own.
  readonly files?: readonly FileRef[];

  // The pictures that a feature shows, such as one in a late result.
  readonly pictures?: readonly FileRef[];

  // For the owner's message, the zone and the name of the device it was written on, and when the
  // device says it was written.
  readonly zone?: string;
  readonly session?: string;
  readonly writtenAtMs?: number;

  // The owner said it aloud, such as on a call, so a word may have been misheard.
  readonly isSpoken?: true;

  // The assistant said it, and whoever heard it may not have heard it to its end.
  readonly isCutShort?: true;

  // When what the message tells of was due, where that is not when it came.
  readonly dueAtMs?: number;

  // For a late result, what its action changed. Left out when it changed nothing.
  readonly changed?: Changed;

  // The subject a transcript copy of the text copies, so forgetting the message erases the copy.
  readonly source: SubjectRef;

  // The items the text shows the model, such as a skill's version, which the loop counts as
  // seen while the message stays in the model's window.
  readonly shownItems?: readonly string[];
}

export type TurnOutcome = 'finished' | 'interrupted' | 'failed' | 'limit';

// Why a turn failed, for a thread that words its own failures.
export interface TurnFailure {
  // The loop's own sentence, which says how to retry only where writing again would.
  readonly text: string;

  // The provider's own words for the last request that failed, which come from outside nixie, or null
  // when none are left or the text already gives them.
  readonly lastError: string | null;
}

export interface TurnEnded {
  readonly turnID: string;
  readonly outcome: TurnOutcome;

  // The scope the turn opened under, which can differ from the listed thread's once the turn
  // ends because the thread moved on, such as to a task's next run.
  readonly scopeID?: string;

  // Why the turn failed, for a thread that tells its own reader.
  readonly failure?: TurnFailure;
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

  // null when the provider reported none.
  readonly usage: ModelUsage | null;

  // true when the provider refused it before it began to answer, or never got it, so it cost nothing.
  readonly isFree: boolean;

  // The scope the request's turn opened under, as on its turn end.
  readonly scopeID?: string;

  // The provider and the model that the user's choice named.
  readonly sentTo: SentTo;

  // The place in the log of the request's start.
  readonly startedSeq: number;

  // Why it failed, or null when it answered or was cut off.
  readonly error: FailureKind | null;

  // What cut it off, when something did. One that a forget cut counts as no try.
  readonly cutBy?: 'restart' | 'forget' | 'user';
}

export type SentTo = Pick<ModelChoice, 'provider' | 'model'>;

// One request's end for whoever prices it or hears that a key was refused, whatever thread it was on.
export interface PricedRequest
  extends Omit<RequestEnded, 'turnID' | 'purpose' | 'scopeID' | 'sentTo' | 'cutBy'>, SentTo {
  readonly feature: string;

  // asker when the work that asked a question ended before the answer.
  readonly cutBy?: NonNullable<RequestEnded['cutBy']> | 'asker';

  // ask for a feature's question with no thread, which has no turn and no run either.
  readonly purpose: RequestEnded['purpose'] | 'ask';
  readonly threadID: string | null;
  readonly turnID: string | null;
  readonly run: SubjectRef | null;
}

// limit ends the turn with outcome limit before any further request. The answer already returned
// is kept and delivered; the tool uses it asked for do not run.
export type RequestVerdict = 'go-on' | 'limit';

export interface IdleWake {
  readonly afterMs: number;

  // Gets the zone that the thread's step reads times in.
  readonly renderText: (nowMs: number, zone: string) => string;
}

// What a tool surface needs of a thread's step. It acts through act, under a key that acts once.
export type ToolStep = Pick<Step, 'thread' | 'capability' | 'act' | 'findAction' | 'stopped'>;

// Context sources, such as memory and the skill catalog.

export interface ContextQuery {
  readonly threadID: string;
  readonly text: string;

  // The user's IANA zone as the thread's step read it, for each time a source writes.
  readonly zone: string;

  // Changes whenever a compaction drops earlier context, so a source resends what it gave before.
  readonly epoch: string;

  // The sources of every block the model's next request still carries.
  readonly given: readonly SubjectRef[];

  // The shown items of every block the model's next request still carries, so a source sends an item
  // once per epoch and again only at a new version.
  readonly givenItems: readonly string[];

  // How much the thread's model can hold, which a source may fit its blocks to.
  readonly contextWindow: number;

  // The name of the thread's model, or null while it has none.
  readonly model: string | null;

  // Why a transcript opens now, so a source can add its status lines, or null when none does.
  // definitions says that the prompt or the tools changed, or that nixie kept none.
  readonly opening:
    | 'first'
    | 'fresh'
    | 'compaction'
    | 'forget'
    | 'expiry'
    | 'import'
    | 'overflow'
    | 'definitions'
    | 'model'
    | null;

  // What the thread's actions changed since the sources were last asked, in order: with text empty,
  // those of the answer whose tools ended just now, and beside a turn's messages those of its late
  // results.
  readonly changed: readonly Changed[];

  // Runs an operation the distribution lets a source run, for the thread and under its rules, so a
  // stopped run stops a source's reads too. The model never sees it as a tool.
  readonly act: (operation: string, input: unknown) => Promise<ActionResult | OverLimit>;
}

export interface ContextBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly SubjectRef[];

  // One per item the block gave, as <namespace>:<id>@<version>, such as memory:k3f9@4. The
  // loop stores shown items in the clear, so a shown item holds an ID and a version, never words.
  readonly shownItems?: readonly string[];

  // The text is one status line, which leads the transcript that opens. The model reads no title of it,
  // and the loop keeps no shown item. A read that opens no transcript drops the block.
  readonly isStatus?: true;

  // The system-message type that the block takes in a transcript that it opens. It follows the status
  // lines there, ahead of the summary and the recent messages, with no title. A read that opens no
  // transcript shows the block as any other.
  readonly opensAs?: string;
}

// What an action that ended as done changed, by its content. A private action has none.
export interface Changed {
  readonly operation: string;
  readonly text: string;
}

// Reads what it quotes afresh each time: words it kept from before could be ones the user forgot since.
export type ContextSource = (
  query: ContextQuery,
  signal: AbortSignal,
) => Promise<readonly ContextBlock[]>;

// Tool instructions. Every model surface asks the gate before an operation runs.

export interface GateQuery {
  readonly threadID: string;
  readonly operation: string;

  // The operation as the model wrote it: a tool's name, or a function in a script.
  readonly name: string;

  // The name of the operation's own tool, whichever surface the model used.
  readonly toolName: string;

  // The sources of every result the thread's model has received since its last compaction.
  readonly seen: readonly SubjectRef[];

  // The shown items of every result the thread's next request still carries, so a gate knows what the
  // model holds apart from what a result copied words from.
  readonly seenItems: readonly string[];
}

export type GateDecision =
  | { readonly kind: 'run' }
  | {
      readonly kind: 'stop';
      readonly text: string;
      readonly sources: readonly SubjectRef[];

      // The items the text shows the model, as a tool result's. Required, so a gate
      // that delivers instructions can't leave the next use blocked until the model reads them.
      readonly shownItems: readonly string[];
    };

export type InstructionGate = (query: GateQuery, signal: AbortSignal) => Promise<GateDecision>;

// The model's tools for one step of a thread.

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;

  // What the tool can call, which the model reads after the description. A transcript keeps it as it
  // opened, so a change to it opens no other, and the model hears the names that came and went.
  readonly catalog?: { readonly text: string; readonly names: readonly string[] };
}

export interface ToolUse {
  readonly threadID: string;

  // What the tool use acts under, so the same ID again acts no second time.
  readonly toolUseID: string;
  readonly name: string;
  readonly input: unknown;
  readonly seen: readonly SubjectRef[];
  readonly seenItems: readonly string[];

  // The tools in the request that this use's answer came from, each in the form the model read. null
  // when nixie no longer holds that request's opening, so it can't tell.
  readonly loaded: readonly ToolSpec[] | null;

  // The zone that its times are read and shown in. Left out, the surface reads the user's.
  readonly zone?: string;

  // Aborts when the user interrupts the turn, and as the step ends.
  readonly signal: AbortSignal;
}

export interface ToolOutcome {
  // The tool use's action result kind, or gated when the instruction gate stopped it.
  readonly kind: ActionResult['kind'] | OverLimit['kind'] | 'gated' | 'interrupted';
  readonly text: string;
  readonly isError: boolean;

  // The subjects the text copies words from, so forgetting one erases the result.
  readonly sources: readonly SubjectRef[] | 'untraced';

  // The action the text is the result of, so the copy expires with it. Left out when nothing acted.
  readonly actionID?: string;

  // true when only the assistant may read the words, such as a private note's.
  readonly isPrivate: boolean;

  // One per item the result delivers, in a context block's form, such as skills:k3f9@4.
  // The loop stores them with the result and gives them back while the next request carries it.
  readonly shownItems?: readonly string[];

  // What the action changed, left out when it changed nothing, or is private.
  readonly changed?: Changed;

  // The tools that the result loads, whole. The agent keeps them with the result, and the model can use
  // each from its next answer on.
  readonly loads?: readonly ToolSpec[];

  // The pictures that the model sees with the text.
  readonly pictures?: readonly FileRef[];
}

// The tools that one feature or one connected server gives a thread.
export interface ToolGroup {
  readonly name: string;

  // One line that says what it is, or null when it gives none.
  readonly about: string | null;
  readonly isFromOutside: boolean;

  // The names of its tools that a search can load.
  readonly waiting: readonly string[];
}

export interface ToolList {
  // Those that start loaded, in an order that depends only on their names, the search last.
  readonly loaded: readonly ToolSpec[];

  // Those of the ask's carried names that the thread is still offered, in their form of now.
  readonly carried: readonly ToolSpec[];
  readonly groups: readonly ToolGroup[];
}

export interface ToolsAsk {
  readonly wired: WiredRead;

  // Whether the model takes a tool after a transcript's first request. When it doesn't, every offered
  // tool starts loaded, and there is no search.
  readonly canLoad: boolean;

  // The names of the tools that the transcript has loaded, or that the one before it had.
  readonly carried: readonly string[];
}

export interface ToolSurface {
  // Whether a use of this name is this surface's to answer.
  readonly has: (name: string) => boolean;
  readonly readTools: (asked: ToolsAsk) => Promise<ToolList>;
  readonly use: (use: ToolUse) => Promise<ToolOutcome>;

  // The operation behind a tool's name, or null when the thread has no such tool, or the tool runs no
  // operation of its own.
  readonly findOperationName: (name: string) => string | null;
}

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
      readonly type: 'tool-use';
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

export interface ModelPicture {
  // The line of the message's text that names the picture, which goes right after it. A tool's result
  // has none, and its pictures follow its text.
  readonly marker?: string;

  // image/png, image/jpeg, image/webp or image/gif
  readonly mediaType: string;

  // base64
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
      readonly toolUseID: string;
      readonly name: string;
      readonly isError: boolean;
      readonly text: string;
      readonly pictures?: readonly ModelPicture[];

      // The tools that the result loaded, which the model can use from its next answer on. A provider
      // sends each form at this place, so what came before it stays the same request.
      readonly loads?: readonly ToolSpec[];
    };

// How many pictures one request carries, and their size together in base64.
export interface PictureLimit {
  readonly count: number;
  readonly bytes: number;
}

export interface ThreadFileInfo {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: number;

  // A recording's length. Left out, or null, for any other file.
  readonly durationMs?: number | null;
}

export type ThreadPicture =
  | { readonly kind: 'picture'; readonly mediaType: string; readonly bytes: Uint8Array }

  // unknown, forgotten, or not the thread's to open
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged' }

  // it doesn't decode
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'too-big' };

// The longest edge in pixels and the size of the copy that is made, and the part of the picture in it.
export interface PictureFit {
  readonly longEdge: number;
  readonly maxBytes: number;
  readonly region?: PictureRegion;
}

// What the loop reads of the files that a thread's messages and results name.
export interface ThreadFiles {
  // The type of a file's subject, by which its short ID is found.
  readonly subjectType: string;

  // null for a file that the thread may not open. With wired, it reads inside that transaction.
  readonly readInfo: (
    threadID: string,
    fileID: string,
    wired?: WiredRead,
  ) => Promise<ThreadFileInfo | DamagedFile | null>;

  // A copy that fits, made for each request and stored nowhere.
  readonly readPicture: (
    threadID: string,
    fileID: string,
    fit: PictureFit,
  ) => Promise<ThreadPicture>;
}

export interface ModelRequest {
  // Stable for one transcript, so a provider can key its prompt cache on it, and the harness its
  // sandbox.
  readonly cacheKey: string;
  readonly system: string;
  readonly tools: readonly ToolSpec[];
  readonly messages: readonly ModelMessage[];

  // The most this answer may write, its reasoning included. Left out, the profile's own limit.
  readonly maxTokens?: number;
}

// What the user chose for a role or a task: a model at one of the connected providers. A turn keeps
// the choice it began with.
export interface ModelChoice {
  // The provider's ID.
  readonly provider: string;
  readonly model: string;
  readonly effort: string;

  // How long the provider keeps the prompt cache. Minutes when left out.
  readonly cacheFor?: 'minutes' | 'hour';

  // The one provider behind this one that may answer. Left out, any may.
  readonly upstream?: string;
}

export type Stop = 'end' | 'tool_uses' | 'output_cap' | 'refusal';

export interface ModelUsage {
  readonly inputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;

  // The part of cacheWriteTokens that the provider keeps for an hour, which costs more. Left out,
  // none is.
  readonly cacheWriteHourTokens?: number;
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

  // The sandbox that runs the request failed, so the model never answered.
  | 'sandbox'

  // The sandbox's memory limit killed the request.
  | 'out_of_memory'

  // nixie itself may not send the request, and trying again can't change that.
  | 'not_allowed'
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

      // The earliest time the provider takes another request, when it said one.
      readonly retryAtMs?: number;

      // The provider refused the request before it began to answer, or never got it, so it cost
      // nothing. Left out when nixie can't tell.
      readonly isFree?: true;
    };

export interface ModelProvider {
  // The most bytes one request may take as JSON. The agent sends nothing past it, and the turn fails
  // with a reason that says so. Left out for a provider with no limit of its own.
  readonly maxRequestBytes?: number;
  readonly stream: (request: ModelRequest, signal: AbortSignal) => AsyncIterable<ModelEvent>;
}

// Sends a harness's request on the network of that one request, with the credential added on the way
// out.
export type SendOut = (url: string, init: RequestInit) => Promise<Response>;

// The sandbox a request runs in. A key's next sandbox has another ID, and starts from its image with
// nothing an earlier request left.
export interface RequestGuest extends Guest {
  readonly sandboxID: string;
}

// Opens the sandbox of a request's transcript, which its cacheKey names. The agent keeps it open for
// the requests that follow, so a harness never closes it. The signal ends only the wait for it.
export type OpenGuest = (cacheKey: string, signal: AbortSignal) => Promise<RequestGuest>;

// One adapter per harness; model APIs are settings of a harness. A harness sees no credential, and
// send is its only way out. It refuses a profile it can't run as it is built, by throwing.
export type Harness<Profile> = (
  profile: Profile,
  send: SendOut,
  openGuest: OpenGuest,
) => ModelProvider;

export interface GuestOpenOptions {
  // Ends a wait, and the sandbox's use: an abort closes it, whatever runs in it.
  readonly signal?: AbortSignal;
}

// The kind of sandbox a harness runs its requests in, one sandbox for each key, asleep while nobody
// has it open. The distribution makes it with the service that runs its sandboxes.
export interface GuestUse {
  readonly service: string;
  readonly [serviceUseMark]: { readonly bind: () => () => void };
  readonly open: (
    key: string,
    options?: GuestOpenOptions,
  ) => Promise<RequestGuest & { readonly close: () => Promise<void> }>;

  // Gives the key's sandbox up with the transaction, even while someone has it open.
  readonly remove: (wired: WiredTx, key: string) => Promise<void>;
}
