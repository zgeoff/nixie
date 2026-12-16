import type {
  CallResult,
  Feature,
  JsonObject,
  JsonValue,
  Operation,
  Ref,
  WriteTx,
} from '@heynixie/core';
import type { RenewalReason } from './state/types.ts';

// Ports. model-loop declares each shape it needs; the distribution passes the matching parts.

// Sends one operation as the assistant, through its granted client, so grants, policy and holds
// apply. Answers stopped until the distribution binds the client after start, and while core stops.
export type Dispatch = (operation: string, input: JsonValue) => Promise<CallResult<unknown>>;

// What the model sees of one operation it may call.
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;

  // The subjects a done result copies words from, such as the memory items a recall returns, so
  // forgetting one erases the result and any summary that holds it.
  readonly sources?: (value: unknown) => readonly Ref[];

  // True when the call's words are for the assistant alone, such as a private note's. value is
  // undefined when the call did not finish. Only the assistant then reads them in the transcript.
  readonly isPrivate?: (input: JsonObject, value: unknown) => boolean;
}

export type ThreadAuthor = 'owner' | 'assistant' | 'sender';

export interface ThreadMessage {
  readonly messageID: string;
  readonly atMs: number;
  readonly from: ThreadAuthor;

  // The sender's name for a delivered message, such as reminders.
  readonly sender?: string;

  // null when the message was forgotten or would not open.
  readonly text: string | null;

  // The record a transcript copy of the text copies, so forgetting the message erases the copy.
  readonly source: Ref;
}

export type ThreadRead =
  | { readonly kind: 'messages'; readonly messages: readonly ThreadMessage[] }
  | { readonly kind: 'unavailable'; readonly reason: string };

export interface ReplyItem {
  // Stable per reply: a repeat of the key delivers nothing new.
  readonly key: string;
  readonly text: string;

  // true for the text that ends the turn: the final answer, or the notice of a failed turn. false
  // for progress text beside a call.
  readonly final: boolean;
}

export type Replied =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

export interface Thread {
  readonly threadID: string;

  // Messages after the one named, oldest first, at most limit of them. unavailable while the
  // assistant's client is not bound or core stops; the loop tries again on its next pass.
  readonly read: (afterMessageID: string | null, limit: number) => Promise<ThreadRead>;

  // Runs in the loop's transaction, so the reply commits with the record of the answer it carries.
  // The receipt names the delivered message, which the transcript copy then copies.
  readonly deliver: (tx: WriteTx, item: ReplyItem) => Replied;

  // The subject type of a receipt, so forgetting the delivered reply erases the transcript copy.
  readonly receiptType: string;

  // The system prompt, the tools and the dispatch of this thread, such as a task's own frame and
  // narrower grant. A thread that leaves one out uses the loop's own.
  readonly system?: string;
  readonly tools?: readonly ToolSpec[];
  readonly dispatch?: Dispatch;

  // Offers the model the loop's silent end, so a turn that only woke it can end with nothing sent.
  readonly canEndSilently?: boolean;

  // Runs in the transaction that records the turn's end, after any final reply, so a thread can
  // act on the end exactly once. A throw rolls back the end and its reply; the next pass tries again.
  readonly turnEnded?: (tx: WriteTx, end: TurnEnded) => void;
}

export interface TurnEnded {
  readonly turnID: string;
  readonly outcome: TurnOutcome;
}

// Threads that come and go, such as tasks. modelLoop runs `slots` workers for the pool; each pass of
// one claims a listed thread no other worker holds and runs it until it waits.
export interface ThreadPool {
  readonly name: string;
  readonly slots: number;
  readonly list: (signal: AbortSignal) => Promise<readonly Thread[]>;
}

// What became of a call the policy held for the owner. unavailable while the host is not bound or
// stops, and the loop asks again on a later pass.
export type HoldState =
  | { readonly kind: 'pending' }
  | { readonly kind: 'approved'; readonly outcome: 'done' | 'failed' | 'invalid' | 'denied' }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'withdrawn' }
  | { readonly kind: 'unavailable' };

export type ReadHold = (holdID: string) => HoldState;

export interface ContextQuery {
  readonly threadID: string;
  readonly text: string;

  // Changes whenever a compaction drops earlier context, so a provider can skip what it already gave.
  readonly epoch: string;

  // The sources of every context block the model's next request still carries, so a reader can
  // leave out a block it already gave.
  readonly given: readonly Ref[];
}

export interface ContextBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly Ref[];
}

export type ReadContext = (
  query: ContextQuery,
  signal: AbortSignal,
) => Promise<readonly ContextBlock[]>;

export type TurnOutcome = 'finished' | 'interrupted' | 'failed' | 'limit';

export type CallOutcome =
  | 'done'
  | 'held'
  | 'denied'
  | 'invalid'
  | 'failed'
  | 'stopped'
  | 'unknown'
  | 'interrupted'
  | 'gated';

// What a gate sees of a call before it runs: the tool, its operation, and the sources of every result
// the thread's model has received since its last compaction, from calls that ran or a gate stopped.
export interface CallGateQuery {
  readonly threadID: string;
  readonly name: string;
  readonly operation: string;
  readonly seen: readonly Ref[];
}

// run: the call goes ahead. stop: the call never runs, and the model reads text as its result,
// which copies sources, so forgetting one erases the result.
export type CallGateDecision =
  | { readonly kind: 'run' }
  | { readonly kind: 'stop'; readonly text: string; readonly sources: readonly Ref[] };

export type GateCall = (query: CallGateQuery, signal: AbortSignal) => Promise<CallGateDecision>;

export type LoopUpdate =
  | { readonly kind: 'turn-started'; readonly threadID: string; readonly turnID: string }
  | {
      readonly kind: 'text-delta';
      readonly threadID: string;
      readonly turnID: string;
      readonly text: string;
    }
  | {
      readonly kind: 'call';
      readonly threadID: string;
      readonly turnID: string;
      readonly name: string;
    }
  | {
      readonly kind: 'call-ended';
      readonly threadID: string;
      readonly turnID: string;
      readonly name: string;
      readonly outcome: CallOutcome;
    }
  | {
      readonly kind: 'turn-ended';
      readonly threadID: string;
      readonly turnID: string;
      readonly outcome: TurnOutcome;
    };

export type WriteUpdate = (update: LoopUpdate) => void;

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

export type ModelMessage =
  | { readonly role: 'user'; readonly text: string }
  | AnswerMessage
  | {
      readonly role: 'result';
      readonly callID: string;
      readonly name: string;
      readonly isError: boolean;
      readonly text: string;
    };

export interface ToolDeclaration {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
}

export interface ModelRequest {
  // Stable for one transcript, so a provider can key its prompt cache on it.
  readonly cacheKey: string;
  readonly system: string;
  readonly tools: readonly ToolDeclaration[];
  readonly messages: readonly ModelMessage[];
}

export type Stop = 'end' | 'calls' | 'output_cap' | 'refusal';

export interface ModelUsage {
  readonly inputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly outputTokens: number;
}

// A retry sends the same input, so invalid_request, auth, billing, quota, account and
// model_not_found end the turn at once; an overflow asks for a compaction; the rest retry later.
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

export interface LoopSettings {
  readonly everyMs: number;
  readonly contextWindow: number;

  // The share of the context window at which a turn start compacts the transcript.
  readonly compactionThreshold: number;

  // The summary's token target, and how many tokens of recent exchanges follow it word for word.
  readonly summaryTokens: number;
  readonly recentTokens: number;
  readonly maxRequestsPerTurn: number;

  // How many failed or interrupted requests in a row end the turn as failed.
  readonly unansweredLimit: number;

  // The wait before a retry, doubled for each failure in a row.
  readonly retryDelayMs: number;
}

export interface ModelLoopOptions {
  readonly provider: ModelProvider;
  readonly dispatch: Dispatch;
  readonly threads: readonly Thread[];
  readonly pools?: readonly ThreadPool[];
  readonly system: string;
  readonly tools?: readonly ToolSpec[];
  readonly context?: readonly ReadContext[];

  // Asked before each call runs, such as to show a skill that covers the tool first.
  readonly gate?: GateCall;
  readonly onUpdate?: WriteUpdate;
  readonly settings?: Partial<LoopSettings>;

  // Leave it out and a held call's outcome never reaches the thread that made it.
  readonly readHold?: ReadHold;
}

export interface InterruptInput {
  readonly threadID: string;
}

export type Interrupted = { readonly kind: 'interrupted' } | { readonly kind: 'idle' };

export interface TranscriptInput {
  readonly threadID: string;
  readonly limit?: number;
}

// One transcript record as the owner inspects it. text is null once erased.
export interface TranscriptEntry {
  readonly eventID: string;
  readonly atMs: number;
  readonly kind: string;
  readonly turnID: string | null;
  readonly detail: JsonObject;
  readonly text: string | null;
}

export interface LoopOperations {
  readonly 'loop.interrupt': Operation<InterruptInput, Interrupted>;
  readonly 'loop.transcript': Operation<TranscriptInput, readonly TranscriptEntry[]>;
}

// One wake for a thread. The key names the wake, such as the idle period it ends.
export interface WakeItem {
  readonly threadID: string;
  readonly key: string;
  readonly text: string;
}

// wake queues a wake for the thread's next inbox read, and readIdleSinceMs tells a trigger when the
// thread last finished a turn. Both run in the caller's transaction.
export type ModelLoop = Feature<LoopOperations> & {
  readonly wake: (tx: WriteTx, item: WakeItem) => void;
  readonly readIdleSinceMs: (tx: WriteTx, threadID: string) => number | null;
};

// Import surface: an importer appends these through the event log, subject
// { type: 'loop-thread', id: threadID }, and the projection builds the rows a live install would.
export interface CursorOpen {
  readonly messageID: string;
}

export interface CompactedOpen {
  readonly turnID: string | null;
  readonly requestID: string | null;
  readonly covers: readonly Ref[];

  // The summary holds words nixie can't trace to what they came from, so the next forget drops it.
  readonly unlinked: boolean;
}

// Marks a thread for renewal: the next request opens with its recent messages read again.
export interface ClearedOpen {
  readonly reason: RenewalReason;

  // The forget the clear followed, or null for an import.
  readonly forgetSeq: number | null;
  readonly untracedSummaries: number;
}

export interface CompactedPayload {
  readonly summary: string;
}
