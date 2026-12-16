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
import type { SkipReason } from './schedule/pick-due-fire.ts';
import type { Trigger } from './schedule/types.ts';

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

// Scheduling's timers, as the scheduling feature declares them. A key starts with the topic.
interface TimerDraft {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;
  readonly payload: JsonObject;
}

export interface Timers {
  readonly at: (tx: WriteTx, timer: TimerDraft) => unknown;
  readonly cancel: (tx: WriteTx, key: string) => unknown;
}

export interface Due {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;
  readonly attempt: number;
  readonly payload: JsonObject;
}

export type DueResult =
  | { readonly kind: 'done' }
  | { readonly kind: 'retry'; readonly reason: string };

type DueHandler = (tx: WriteTx, due: Due) => DueResult;

// The time of the owner's newest message, or null when there is none. A v1 idle window measures
// its quiet from it.
export type ReadLastOwnerMessageAtMs = (tx: WriteTx) => number | null;

export interface ClockWake {
  readonly threadID: string;
  readonly key: string;
  readonly text: string;
}

// Wakes a thread, such as the main conversation, that has sat idle. The model loop answers both
// reads: readIdleSinceMs gives when the thread's last turn ended, or null while it is busy.
export interface IdleClock {
  readonly threadID: string;
  readonly wakeAfterMs: number;
  readonly readIdleSinceMs: (tx: WriteTx, threadID: string) => number | null;
  readonly wake: (tx: WriteTx, item: ClockWake) => void;
}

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

type Replied =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

export type TurnOutcome = 'finished' | 'interrupted' | 'failed' | 'limit';

export interface TurnEnded {
  readonly turnID: string;
  readonly outcome: TurnOutcome;
}

export interface Thread {
  readonly threadID: string;

  // The thread's own system prompt. A thread that leaves it out uses the loop's.
  readonly system?: string;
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

// The task a system prompt is rendered for.
export interface TaskFrame {
  readonly name: string;
  readonly brief: string;
}

export type RenderTaskSystem = (task: TaskFrame) => string;

export interface TasksOptions {
  readonly dispatchFor: DispatchFor;
  readonly deliver: Deliver;
  readonly eraseTranscript: EraseTranscript;

  // The tools a task may be given. A start names some of them, or gets them all.
  readonly tools: readonly ToolSpec[];

  // Renders each task's system prompt from its name and brief. Leave it out to give tasks the
  // loop's own.
  readonly system?: RenderTaskSystem;

  readonly timers: Timers;

  // The IANA zone a schedule whose zone is owner reads in.
  readonly ownerZone: string;
  readonly readLastOwnerMessageAtMs: ReadLastOwnerMessageAtMs;

  // How many tasks run at once. The rest wait their turn.
  readonly slots?: number;

  // How many messages may pass between tasks and the main thread before one waits for the owner.
  readonly hopLimit?: number;
  readonly cleanupEveryMs?: number;

  // Left out, the clock stays off.
  readonly idleClock?: IdleClock;
}

// State.

// running: listed for the model loop. idle: a job's task between runs. done, failed, interrupted
// and stopped: how its last turn ended, or a stop before it ended.
export type TaskState = 'running' | 'idle' | 'done' | 'failed' | 'interrupted' | 'stopped';

// How one run of a task ended.
export type RunEndState = Exclude<TaskState, 'running' | 'idle'>;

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
  readonly job_id: string | null;
  readonly started_event_id: string;
  readonly name_digest: string;
  readonly brief_digest: string;
  readonly state: TaskState;
  readonly tools: string;

  // The event that opened the current run: the start of a task, or the fire of a job's run.
  readonly run_event_id: string;
  readonly run_at_ms: number;
  readonly reply_event_id: string | null;
  readonly created_at_ms: number;
  readonly ended_at_ms: number | null;
  readonly cleaned: number;

  // How many messages led to the current run: 0 for a job's fire, the starter's count plus 1 for a
  // start.
  readonly hop: number;

  // The newest message of the current run that the task's thread has read, or null for none yet.
  readonly read_message_id: string | null;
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
    }

  // The start would pass the hop limit: the owner writes first.
  | { readonly kind: 'hop-limit'; readonly hopLimit: number };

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

export type ForgetTaskOutput =
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'not-found' }

  // A job's task goes with its job: forget the job instead.
  | { readonly kind: 'belongs-to-job'; readonly jobID: string };

export interface RunnableTask {
  readonly taskID: string;

  // The name and brief the task started with, or the task's ID and an empty brief once erased.
  readonly name: string;
  readonly brief: string;
  readonly tools: readonly string[];

  // The event that opened the task's current run. A turn acts only for the run it started in.
  readonly runEventID: string;

  // The job the task runs for.
  readonly jobID?: string;
}

export interface InboxInput {
  readonly taskID: string;
  readonly afterMessageID: string | null;
}

export type InboxOutput =
  | {
      readonly kind: 'messages';

      // The event that opened the run these messages belong to.
      readonly runEventID: string;
      readonly messages: readonly ThreadMessage[];
    }
  | { readonly kind: 'ended' };

// The main thread's message to a task.
export interface MessageTaskInput {
  // A task's ID, as tasks_list shows it.
  readonly to: string;
  readonly text: string;

  // false leaves the message for the task's next turn. A task resting between a job's runs reads
  // it in its next run either way.
  readonly wake?: boolean;
}

// A task's message to another task or to the main thread. The task's thread fills from.
export interface SendTaskMessageInput extends MessageTaskInput {
  readonly from: string;
}

// held: past the hop limit; a task gets it with no wake, and the main thread not at all.
// next-run: the task rests between a job's runs and reads it in its next run.
export type MessageHold = 'hop-limit' | 'next-run';

export type MessageTaskOutput =
  | {
      readonly kind: 'sent';
      readonly messageID: string;
      readonly hop: number;
      readonly woke: boolean;
      readonly hold: MessageHold | null;
    }
  | {
      readonly kind: 'refused';
      readonly reason: 'self' | 'not-found' | 'ended' | 'sender-ended';
      readonly sentence: string;
    };

// scheduled: its timer is armed. unscheduled: the owner or the assistant took it off. spent: no
// slot is left, such as a one-shot that fired.
export type JobState = 'scheduled' | 'unscheduled' | 'spent';

export interface JobView {
  readonly jobID: string;

  // null once erased.
  readonly name: string | null;
  readonly trigger: Trigger;
  readonly tools: readonly string[];
  readonly state: JobState;
  readonly nextFireAtMs: number | null;
  readonly fires: number;
  readonly skips: number;

  // The job's one task, whose thread every run continues.
  readonly taskID: string;
  readonly createdAtMs: number;
}

export interface JobRow {
  readonly job_id: string;
  readonly scheduled_event_id: string;
  readonly tools: string;
  readonly trigger: string;
  readonly state: JobState;
  readonly after_ms: number;
  readonly next_fire_at_ms: number | null;
  readonly armed_key: string | null;
  readonly fires: number;
  readonly skips: number;
  readonly task_id: string;

  // The newest slot that came due while a run worked, which runs when that run ends.
  readonly queued_slot_ms: number | null;
  readonly created_at_ms: number;
}

// A start's name, brief and tools, with at for one time or schedule for a repeat.
export type ScheduleTaskInput = StartTaskInput & Trigger;

export type ScheduleTaskOutput =
  | {
      readonly kind: 'scheduled';
      readonly jobID: string;
      readonly tools: readonly string[];
      readonly nextFireAtMs: number | null;

      // true when a job with the same name and brief was already scheduled, and is returned.
      readonly isRepeat: boolean;
    }
  | {
      readonly kind: 'unknown-tools';
      readonly unknown: readonly string[];
      readonly available: readonly string[];
    }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly path: string;
      readonly sentence: string;
    }
  | { readonly kind: 'in-the-past'; readonly nowMs: number };

export interface ListJobsInput {
  // scheduled (the default): jobs with a timer armed. all: every job.
  readonly include?: 'scheduled' | 'all';
}

export interface JobIDInput {
  readonly jobID: string;
}

export type UnscheduleJobOutput =
  | { readonly kind: 'unscheduled' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'ended'; readonly state: JobState };

export type ForgetJobOutput = { readonly kind: 'forgotten' } | { readonly kind: 'not-found' };

export interface TaskOperations {
  readonly 'tasks.start': Operation<StartTaskInput, StartTaskOutput>;
  readonly 'tasks.list': Operation<ListTasksInput, readonly TaskView[]>;
  readonly 'tasks.stop': Operation<TaskIDInput, StopTaskOutput>;
  readonly 'tasks.forget': Operation<TaskIDInput, ForgetTaskOutput>;
  readonly 'tasks.schedule': Operation<ScheduleTaskInput, ScheduleTaskOutput>;
  readonly 'tasks.jobs': Operation<ListJobsInput, readonly JobView[]>;
  readonly 'tasks.unschedule': Operation<JobIDInput, UnscheduleJobOutput>;
  readonly 'tasks.forget-job': Operation<JobIDInput, ForgetJobOutput>;

  readonly 'tasks.message': Operation<MessageTaskInput, MessageTaskOutput>;
  readonly 'tasks.send': Operation<SendTaskMessageInput, MessageTaskOutput>;

  // The model loop's reads, through the assistant's client.
  readonly 'tasks.runnable': Operation<Readonly<Record<string, never>>, readonly RunnableTask[]>;
  readonly 'tasks.inbox': Operation<InboxInput, InboxOutput>;
}

export interface Tasks extends Feature<TaskOperations> {
  // The distribution passes it to the model loop's pools.
  readonly pool: ThreadPool;
  readonly workers: readonly Worker[];

  // The distribution passes it to scheduling as the handler of the tasks topic.
  readonly onDue: DueHandler;
}

// Events, on the subject { type: 'task', id: taskID } or { type: 'task-job', id: jobID }. An
// importer appends these payloads through the event log, and the projection builds the same rows
// a live install would.

export interface TaskStartedOpen {
  readonly nameDigest: string;
  readonly briefDigest: string;
  readonly tools: readonly string[];

  // How many messages led to the start. Absent reads as 0.
  readonly hop?: number;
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
  readonly state: RunEndState;

  // The hop of the report or notice the end delivered to the main thread, absent when it sent none.
  readonly reportHop?: number;
}

// A run of a job's task ended, and the task waits for the job's next run.
export interface TaskRestedOpen {
  readonly state: RunEndState;
  readonly reportHop?: number;
}

// A message, on the receiving task's subject, or on the sending task's for one to the main thread.
// from and to are task IDs or conversation.
export interface TaskMessagedOpen {
  readonly from: string;
  readonly to: string;
  readonly hop: number;

  // sent: delivered. held: past the hop limit, kept from the main thread. next-run: waits for the
  // receiver's next run.
  readonly state: 'sent' | 'held' | 'next-run';

  // true when the message keeps its receiver's run going for another turn.
  readonly wakes: boolean;
}

export interface TaskMessagedPayload {
  readonly text: string;
}

// The owner was told that messages passed the hop limit.
export interface TaskLimitedOpen {
  readonly hop: number;
}

// The task's thread read its run's messages up to the one named, so a turn that ends knows whether
// a message came after the ones it read.
export interface TaskReadOpen {
  readonly runEventID: string;
  readonly messageID: string;
}

// A task was forgotten while a turn of its thread may still run in the process named.
export interface TaskForgottenOpen {
  readonly bootID: string;
}

// The timer a job's event leaves armed: its key and due time, or null for none.
export interface ArmedTimer {
  readonly key: string | null;
  readonly dueAtMs: number | null;
}

export interface JobScheduledOpen {
  // The job's one task, whose thread every run continues.
  readonly taskID: string;
  readonly nameDigest: string;
  readonly briefDigest: string;
  readonly tools: readonly string[];
  readonly trigger: Trigger;

  // Slots after this time are due.
  readonly afterMs: number;
  readonly armed: ArmedTimer;
}

export interface JobFiredOpen {
  readonly slotMs: number;
  readonly missedCount: number;
  readonly taskID: string;
  readonly armed: ArmedTimer;
}

export interface JobSkippedOpen {
  readonly slotMs: number;
  readonly missedCount: number;
  readonly reason: SkipReason;
  readonly armed: ArmedTimer;
}

// A slot came due while the job's task ran. It runs when that run ends, unless a newer slot
// replaces it first.
export interface JobQueuedOpen {
  readonly slotMs: number;
  readonly missedCount: number;
  readonly armed: ArmedTimer;
}

export interface JobWaitedOpen {
  readonly armed: ArmedTimer;
}

export type TaskEvent =
  | {
      readonly kind: 'tasks.started';
      readonly open: TaskStartedOpen;
    }
  | { readonly kind: 'tasks.replied'; readonly open: TaskRepliedOpen }
  | { readonly kind: 'tasks.ended'; readonly open: TaskEndedOpen }
  | { readonly kind: 'tasks.rested'; readonly open: TaskRestedOpen }
  | { readonly kind: 'tasks.forgotten'; readonly open: TaskForgottenOpen }
  | { readonly kind: 'tasks.forget-ready' }
  | { readonly kind: 'tasks.forget-settled' }
  | { readonly kind: 'tasks.cleaned' }
  | { readonly kind: 'tasks.cleanup-due' }
  | { readonly kind: 'tasks.scheduled'; readonly open: JobScheduledOpen }
  | { readonly kind: 'tasks.fired'; readonly open: JobFiredOpen }
  | { readonly kind: 'tasks.skipped'; readonly open: JobSkippedOpen }
  | { readonly kind: 'tasks.queued'; readonly open: JobQueuedOpen }
  | { readonly kind: 'tasks.waited'; readonly open: JobWaitedOpen }
  | { readonly kind: 'tasks.messaged'; readonly open: TaskMessagedOpen }
  | { readonly kind: 'tasks.limited'; readonly open: TaskLimitedOpen }
  | { readonly kind: 'tasks.read'; readonly open: TaskReadOpen }
  | { readonly kind: 'tasks.unscheduled' };
