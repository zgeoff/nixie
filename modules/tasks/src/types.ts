import type { Deliver, ModelUsage } from '@heynixie/agent';
import type {
  Deferred,
  SubjectRef,
  UntypedCapability,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { SettingsTables } from '@heynixie/settings';
import type { WaitBreak } from '@heynixie/threads';
import type { FeatureTimers, Schedule } from '@heynixie/timers';

export type Parsed<T> =
  | { readonly kind: 'valid'; readonly input: T }
  | { readonly kind: 'invalid'; readonly issue: string };

// A job's repeat. With hours, each run waits until the conversation has been quiet idleMinutes.
export interface JobSchedule extends Schedule {
  readonly idleMinutes?: number;
}

// A job's one time with its offset, or its repeat.
export type JobTiming = { readonly at: string } | { readonly schedule: JobSchedule };

// Ports. Tasks declares each shape it needs; the distribution passes the
// conversation's receiver and reads, the loop's runtime and a capability maker over the host.

// Makes a capability for the assistant that reaches only the operations named, for the cause given.
// The distribution refuses a reach wider than the assistant's.
export type MakeCapability = (
  reach: readonly string[],
  cause: readonly SubjectRef[],
  run: SubjectRef,
) => UntypedCapability;

// What a job needs of the timers service: a time it can set, and take back.
export type Timers = Pick<FeatureTimers, 'at' | 'cancel'>;

// The loop's erase of one thread's transcript.
export interface TranscriptEraser {
  readonly eraseTranscript: WiredPort<[threadID: string], void>;
}

// A task's limits on one run. null means no limit on that meter.
export interface TaskLimits {
  readonly turns: number | null;
  readonly dollars: number | null;
}

// A change to one level of the limits: a meter left out keeps its value, and null clears it.
export interface MeterChange {
  readonly turns?: number | null | undefined;
  readonly dollars?: number | null | undefined;
}

// The owner's limits for a task run: the default a run takes on each meter it leaves out, and the
// most a run may ask for. null is no limit.
export interface LimitSettings {
  readonly default: TaskLimits;
  readonly max: TaskLimits;
}

// Prices one model request in US dollars at the prices quoted when it started, or gives null when
// the stored prices don't cover the model that answered or changed since. Tasks calls it inside a
// write transaction, so it does no outside I/O.
export type PriceAnswer = WiredReadPort<
  [usage: ModelUsage, source: AnswerSource, startedAtMs: number],
  number | null
>;

export interface AnswerSource {
  readonly provider: string;
  readonly api: string;
  readonly model: string;
}

export interface TaskTool {
  readonly name: string;
  readonly operation: string;

  // The feature that brings the operation's own, as one does for each server's tools, or null.
  readonly broughtBy: string | null;

  // false for a tool this deployment can't run, such as one whose runner it lacks. A task may be
  // given one, and its runs go without it.
  readonly canRun: boolean;
}

export type PolledTaskTool = Pick<TaskTool, 'name' | 'operation'>;

// The task a system prompt is rendered for.
export interface TaskFrame {
  readonly name: string;
  readonly brief: string;

  // true for a job's task, which rests between runs and reports at the end of each.
  readonly restsBetweenRuns: boolean;
}

export type RenderTaskSystem = (task: TaskFrame) => string;

// The distribution's ID source, which draws each process's own ID.
export interface TaskIDs {
  readonly uuid: () => string;
}

// A job an import carries over from an earlier system.
export interface CarriedJob {
  // The time the job's slots count from, so the job catches up, once, the runs the earlier system
  // missed, as its catch-up allows.
  readonly afterMs: number;

  // The ID the job's task takes, so what the earlier system kept under that task stays with the
  // job, or null to mint one. No task may hold it yet.
  readonly taskID: string | null;
}

export interface TasksOptions {
  readonly makeCapability: Deferred<MakeCapability>;
  readonly runtime: Deferred<TranscriptEraser>;
  readonly deliver: Deliver;
  readonly ids: TaskIDs;

  // The tools a task may be given and can use now, each with the operation it names. A start names
  // some of them, or gets them all, and a run is offered only these.
  readonly taskTools: readonly PolledTaskTool[];

  // Every tool a job may be granted, such as one whose runner this deployment lacks. A run is
  // offered only the granted tools that are among the task tools. Leave it out to grant only those.
  readonly grantableTools?: readonly PolledTaskTool[];

  // Renders each task's system prompt from its name and brief. Leave it out to give tasks the
  // loop's own.
  readonly system?: RenderTaskSystem;

  // Marks text from outside nixie, such as a provider's error in a failed task's report, so the model
  // never reads it as nixie's own words.
  readonly renderOutsideText: (text: string) => string;

  // The owner's IANA zone, read on each use, so a schedule in the owner's zone follows a change.
  readonly readZone: () => string;

  // What an import carries over into the job it schedules next, read as each job is scheduled, or
  // null for a job of this system's own. Leave it out in a running system.
  readonly readCarriedJob?: () => CarriedJob | null;

  // The time of the owner's newest message, or null when there is none.
  readonly readLastOwnerMessageAtMs: WiredReadPort<[], number | null>;

  readonly priceAnswer: PriceAnswer;

  // false while no prices are stored, which refuses every dollar limit at start and schedule.
  readonly hasPrices: WiredReadPort<[], boolean>;

  // The family each operation's question lists under, for each operation that isn't a plain action,
  // such as 'skills.write': 'skill'. Leave it out to list every question as an action.
  readonly family?: Readonly<Record<string, QuestionFamily>>;

  // How many tasks run at once. The rest wait their turn.
  readonly slots?: number;

  // How many messages may pass between tasks and the main thread before one waits for the owner.
  readonly hopLimit?: number;
  readonly cleanupEveryMs?: number;
}

// The kind of question the assistant lists, in v1's words for a proposal's family.
export type QuestionFamily = 'action' | 'skill' | 'rule_change' | 'mcp' | 'prompt';

// State.

// running: listed for the model loop. idle: a job's task between runs. limited: a run at one of its
// limits, which waits for the owner to raise it. done, failed, interrupted and stopped: how its
// last turn ended, or a stop before it ended.
export type TaskState =
  | 'running'
  | 'idle'
  | 'limited'
  | 'done'
  | 'failed'
  | 'interrupted'
  | 'stopped';

// How one run of a task ended.
export type RunEndState = Exclude<TaskState, 'running' | 'idle' | 'limited'>;

// unpriced: a dollar-limited run's request that the prices couldn't cover.
export type LimitMeter = 'turns' | 'dollars' | 'unpriced';

interface TaskItemsTable {
  task_id: string;
  job_id: string | null;
  started_event_id: string;
  name_digest: string;
  brief_digest: string;
  state: TaskState;

  // The tool names the task holds, as JSON, and the operations they name.
  tools: string;
  reach: string;

  // The event that opened the current run, and the run's subject.
  run_event_id: string;
  run_id: string | null;
  run_at_ms: number;
  reply_event_id: string | null;
  reply_seq: number | null;
  created_at_ms: number;
  ended_at_ms: number | null;
  cleaned: number;

  // How many messages led to the current run: 0 for a job's fire, the starter's count plus 1 for a
  // start.
  hop: number;

  // The newest message of the current run that the task's thread has read, or null for none yet.
  read_message_id: string | null;

  // The thread that started the task or scheduled its job, which hears what it no longer can.
  starter_thread: string | null;
  limit_turns: number | null;
  limit_dollars: number | null;
  used_turns: number;
  used_dollars: number;

  // The meter a limited run stopped at.
  limit_meter: LimitMeter | null;
}

interface TaskJobsTable {
  job_id: string;
  scheduled_event_id: string;
  name_digest: string;
  brief_digest: string;
  tools: string;
  trigger: string;
  state: JobState;
  after_ms: number;
  next_fire_at_ms: number | null;
  armed_key: string | null;

  // The zone the armed timer was picked in, for a schedule in the owner's zone, else null.
  armed_zone: string | null;
  fires: number;
  skips: number;
  task_id: string;

  // The limits the job named; each null meter takes the owner's default when a run opens.
  limit_turns: number | null;
  limit_dollars: number | null;
  created_at_ms: number;
}

interface TaskForgetsTable {
  task_id: string;
  run_id: string;
  boot_id: string;
  ready: number;
  forgotten_at_ms: number;
}

export interface TaskMessagesTable {
  message_id: string;
  kind: 'message' | 'report' | 'notice';
  from_task: string;
  to_task: string;
  hop: number;
  state: 'sent' | 'held' | 'next-run';
  wakes: number;
  run_event_id: string | null;
  sent_at_ms: number;

  // A delivered item's sender and the subject its text copies, else null.
  sender: string | null;
  source_type: string | null;
  source_id: string | null;
  delivery_key: string | null;
}

// A task on a thread of the threads service. Its name, its brief and what it said stay in its
// sealed events.
export interface TaskItemRow {
  task_id: string;
  created_event_id: string;
  is_ongoing: 0 | 1;

  // The actions the task was given and where each came from, as JSON, or null for all that a task
  // may hold.
  actions: string | null;
  has_persona: 0 | 1;
  has_memory: 0 | 1;

  // The limits it asked for. Each null meter takes the user's default as a run opens.
  limit_turns: number | null;
  limit_dollars: number | null;
  created_at_ms: number;

  // The event that says the task ends itself with this turn, or null.
  ending_event_id: string | null;
  state: 'open' | TaskEndState;
  ended_at_ms: number | null;

  // Why its wait can't fire, or null for one that can.
  wait_break: WaitBreak | null;
  reply_event_id: string | null;
}

export interface TaskRunRow {
  run_id: string;
  task_id: string;
  thread_id: string;
  state: 'open' | RunOutcome;
  limit_turns: number | null;
  limit_dollars: number | null;
  used_turns: number;
  used_dollars: number;

  // The meter the run reached, or null while each has room.
  limit_meter: RunMeter | null;
  reply_event_id: string | null;
  opened_seq: number;
}

// How a task ended. ended: it ended itself. skipped: its only time came while it was held.
export type TaskEndState = 'done' | 'failed' | 'stopped' | 'ended' | 'skipped';

type RunOutcome = 'done' | 'failed' | 'stopped';

// no-price: the run has a dollar limit, and its model has no price to count with.
export type RunMeter = LimitMeter | 'no-price';

export interface TasksTables extends SettingsTables<'tasks', 'settings'> {
  tasks_tasks: TaskItemRow;
  tasks_runs: TaskRunRow;
  tasks_items: TaskItemsTable;
  tasks_jobs: TaskJobsTable;
  tasks_forgets: TaskForgetsTable;
  tasks_messages: TaskMessagesTable;
}

export interface TasksScope {
  readonly name: 'tasks';
  readonly tables: TasksTables;
  readonly subjects: 'tasks.task' | 'tasks.job' | 'tasks.run' | 'tasks.settings';
}

export type TaskRow = TaskItemsTable;

export type JobRow = TaskJobsTable;

// held: past the hop limit; a task gets it with no wake, and the main thread not at all.
// next-run: the task rests between a job's runs and reads it in its next run.
export type MessageHold = 'hop-limit' | 'next-run';

// scheduled: its timer is armed. unscheduled: the owner or the assistant took it off. spent: no
// slot is left, such as a one-shot that fired.
export type JobState = 'scheduled' | 'unscheduled' | 'spent';

// Events. Clear fields hold IDs, digests, times and states; the name, the brief and each text stay
// in the sealed payload. An importer appends these, and the projection builds the same rows a live
// install would.

export interface TaskStartedClear {
  readonly nameDigest: string;
  readonly briefDigest: string;
  readonly tools: readonly string[];
  readonly reach: readonly string[];

  // How many messages led to the start. Absent reads as 0.
  readonly hop?: number;
  readonly starterThread: string | null;
  readonly limits: TaskLimits;
}

// A run opened on its own subject: a start's only run, or a job's fire.
export interface RunOpenedClear {
  readonly taskID: string;
  readonly jobID: string | null;
}

export interface TaskEndedClear {
  readonly state: RunEndState;

  // The hop of the report or notice the end delivered to the main thread, absent when it sent none.
  readonly reportHop?: number;
}

// A message, on the receiving task's subject, or on the sending task's for one to the main thread.
// from and to are task IDs or conversation.
export interface TaskMessagedClear {
  readonly from: string;
  readonly to: string;
  readonly hop: number;

  // sent: delivered. held: past the hop limit, kept from the main thread. next-run: waits for the
  // receiver's next run.
  readonly state: 'sent' | 'held' | 'next-run';

  // true when the message keeps its receiver's run going for another turn.
  readonly wakes: boolean;
}

// The timer a job's event leaves armed: its key, due time and the zone it was picked in.
export interface ArmedTimer {
  readonly key: string | null;
  readonly dueAtMs: number | null;
  readonly zone: string | null;
}
