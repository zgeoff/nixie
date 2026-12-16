import type {
  CallContext,
  CallResult,
  Feature,
  JsonObject,
  JsonValue,
  Operation,
  Ref,
  Worker,
  WriteTx,
} from '@heynixie/core';

// Ports. Tasks declares each shape it needs; the distribution passes the model loop's matching
// parts, the conversation's receiver and core's clients.

// A client of the assistant that holds only the operations named, within the assistant's grant, and
// carries the context to core, so a rule can tell a task's call from the conversation's. Answers
// stopped until the distribution binds it after start.
export type DispatchFor = (operations: readonly string[], context?: CallContext) => Dispatch;

export type Dispatch = (operation: string, input: JsonValue) => Promise<CallResult<unknown>>;

// What the model sees of one operation it may call, as the model loop declares it.
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;
  readonly sources?: (value: unknown) => readonly Ref[];
}

export interface DeliveryItem {
  readonly key: string;
  readonly text: string;

  // The record the text is copied from, so erasing it erases the copy too.
  readonly source: Ref;
}

export type Received =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

// The main thread's receiver, which takes a task's report or failure notice.
export type Deliver = (tx: WriteTx, item: DeliveryItem) => Received;

// Erases the transcript the model loop keeps for one thread.
export type EraseTranscript = (tx: WriteTx, threadID: string) => void;

// The model loop's thread shapes, which a task fills.

export interface ThreadMessage {
  readonly messageID: string;
  readonly atMs: number;
  readonly from: 'owner' | 'assistant' | 'sender';
  readonly sender?: string;
  readonly text: string | null;
  readonly source: Ref;
}

export type ThreadRead =
  | { readonly kind: 'messages'; readonly messages: readonly ThreadMessage[] }
  | { readonly kind: 'unavailable'; readonly reason: string };

export interface ReplyItem {
  readonly key: string;
  readonly text: string;
  readonly final: boolean;
}

export type Replied =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

export type TurnOutcome = 'finished' | 'interrupted' | 'failed' | 'limit';

export interface TurnEnded {
  readonly turnID: string;
  readonly outcome: TurnOutcome;
}

export interface Thread {
  readonly threadID: string;
  readonly read: (afterMessageID: string | null, limit: number) => Promise<ThreadRead>;
  readonly deliver: (tx: WriteTx, item: ReplyItem) => Replied;
  readonly receiptType: string;
  readonly tools: readonly ToolSpec[];
  readonly dispatch: Dispatch;
  readonly turnEnded: (tx: WriteTx, end: TurnEnded) => void;
}

export interface ThreadPool {
  readonly name: string;
  readonly slots: number;
  readonly list: (signal: AbortSignal) => Promise<readonly Thread[]>;
}

export interface TasksOptions {
  readonly dispatchFor: DispatchFor;
  readonly deliver: Deliver;
  readonly eraseTranscript: EraseTranscript;

  // The tools a task may be given. A start names some of them, or gets them all.
  readonly tools: readonly ToolSpec[];

  // How many tasks run at once. The rest wait their turn.
  readonly slots?: number;
  readonly cleanupEveryMs?: number;
}

// State.

// running: listed for the model loop. done: its turn finished, with or without a report.
// failed: its turn failed or hit the request limit. interrupted: the owner cut its turn.
// stopped: stopped before its turn ended.
export type TaskState = 'running' | 'done' | 'failed' | 'interrupted' | 'stopped';

export interface TaskView {
  readonly taskID: string;

  // null once erased.
  readonly name: string | null;
  readonly state: TaskState;
  readonly tools: readonly string[];
  readonly report: string | null;
  readonly createdAtMs: number;
  readonly endedAtMs: number | null;
}

export interface TaskRow {
  readonly task_id: string;
  readonly started_event_id: string;
  readonly name_digest: string;
  readonly brief_digest: string;
  readonly state: TaskState;
  readonly tools: string;
  readonly reply_event_id: string | null;
  readonly created_at_ms: number;
  readonly ended_at_ms: number | null;
  readonly cleaned: number;
}

// Operations.

export interface StartTaskInput {
  readonly name: string;
  readonly brief: string;

  // Tool names. Leave it out to give the task every tool a task may hold.
  readonly tools?: readonly string[];
}

export type StartTaskOutput =
  | {
      readonly kind: 'started';
      readonly taskID: string;
      readonly tools: readonly string[];

      // true when a task with the same name and brief was already running, and is returned.
      readonly isRepeat: boolean;
    }
  | {
      readonly kind: 'unknown-tools';
      readonly unknown: readonly string[];
      readonly available: readonly string[];
    };

export interface ListTasksInput {
  // running (the default): tasks still at work. all: every task, ended ones too.
  readonly include?: 'running' | 'all';
}

export interface TaskIDInput {
  readonly taskID: string;
}

export type StopTaskOutput =
  | { readonly kind: 'stopped' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'ended'; readonly state: TaskState };

export type ForgetTaskOutput = { readonly kind: 'forgotten' } | { readonly kind: 'not-found' };

export interface RunnableTask {
  readonly taskID: string;
  readonly tools: readonly string[];
}

export interface InboxInput {
  readonly taskID: string;
  readonly afterMessageID: string | null;
}

export type InboxOutput =
  | { readonly kind: 'messages'; readonly messages: readonly ThreadMessage[] }
  | { readonly kind: 'ended' };

export interface TaskOperations {
  readonly 'tasks.start': Operation<StartTaskInput, StartTaskOutput>;
  readonly 'tasks.list': Operation<ListTasksInput, readonly TaskView[]>;
  readonly 'tasks.stop': Operation<TaskIDInput, StopTaskOutput>;
  readonly 'tasks.forget': Operation<TaskIDInput, ForgetTaskOutput>;

  // The model loop's reads, through the assistant's client.
  readonly 'tasks.runnable': Operation<Readonly<Record<string, never>>, readonly RunnableTask[]>;
  readonly 'tasks.inbox': Operation<InboxInput, InboxOutput>;
}

export interface Tasks extends Feature<TaskOperations> {
  // The distribution passes it to the model loop's pools.
  readonly pool: ThreadPool;
  readonly workers: readonly Worker[];
}

// Events. Every event's subject is { type: 'task', id: taskID }. These payloads are the public
// import surface: an importer appends them through the event log and the projection builds the
// same rows a live install would.

export interface TaskStartedOpen {
  readonly nameDigest: string;
  readonly briefDigest: string;
  readonly tools: readonly string[];
}

export interface TaskStartedPayload {
  readonly name: string;
  readonly brief: string;
}

export interface TaskRepliedOpen {
  readonly key: string;
  readonly final: boolean;
}

export interface TaskRepliedPayload {
  readonly text: string;
}

export interface TaskEndedOpen {
  readonly state: Exclude<TaskState, 'running'>;
}

export type TaskEvent =
  | {
      readonly kind: 'tasks.started';
      readonly open: TaskStartedOpen;
    }
  | { readonly kind: 'tasks.replied'; readonly open: TaskRepliedOpen }
  | { readonly kind: 'tasks.ended'; readonly open: TaskEndedOpen }
  | { readonly kind: 'tasks.cleaned' }
  | { readonly kind: 'tasks.cleanup-due' };
