import type { ModelChoice, ModelUsage } from '@heynixie/agent';
import type { WiredReadPort } from '@heynixie/kernel';
import type { SettingsTables } from '@heynixie/settings';
import type { WaitBreak } from '@heynixie/threads';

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

// What one model request cost in US dollars, or null when nixie knows no price for its model. Tasks
// calls it inside a write transaction, so it does no outside I/O.
export type FindPrice = WiredReadPort<
  [model: Pick<ModelChoice, 'provider' | 'model'>, usage: ModelUsage],
  number | null
>;

export interface TaskTool {
  readonly name: string;
  readonly operation: string;

  // The operations that come with this one, such as those that read and stop what it starts. Left out,
  // none does.
  readonly covers?: readonly string[];

  // The feature that brings the operation's own, as one does for each server's tools, or null.
  readonly broughtBy: string | null;

  // false for a tool this deployment can't run, such as one whose runner it lacks. A task may be
  // given one, and its runs go without it.
  readonly canRun: boolean;
}

// unpriced: a dollar-limited run's request that the prices couldn't cover, or whose answer did not
// say what it used.
export type LimitMeter = 'turns' | 'dollars' | 'unpriced';

// A task on a thread of the threads service. Its name, its brief and what it said stay in its
// sealed events.
export interface TaskItemRow {
  task_id: string;

  // The event that made or last changed it, which holds its name, its brief and what it waits for.
  definition_event_id: string;

  // All else it was given, as JSON.
  definition: string;
  is_ongoing: 0 | 1;

  // The one thread of an ongoing task, or null for a task that opens a thread at each start.
  thread_id: string | null;
  created_at_ms: number;

  // The event that says the task ends itself with this turn, or null.
  ending_event_id: string | null;
  state: 'open' | TaskEndState;
  ended_at_ms: number | null;

  // Why nothing starts it, or null.
  wait_break: TaskWaitBreak | null;
  reply_event_id: string | null;

  // What became of the card for all that it may do, and since when.
  card: TaskCard;
  card_since_ms: number;

  // The task that started it, or null for you and the conversation.
  started_by: string | null;
}

export type TaskCard = 'none' | 'waiting' | 'yes' | 'no' | 'covered';

// Each task above a task that another one started. depth is 0 for the one that started it.
interface TaskAncestorRow {
  task_id: string;
  ancestor_id: string;
  depth: number;
}

// A change that waits for the user's yes. fields, definition and cause are JSON.
export interface TaskPendingRow {
  task_id: string;
  event_id: string;
  fields: string;
  definition: string;
  cause: string;
  actor_id: string;
  undoes: string | null;
  since_ms: number;
}

// Why a task's wait can't start it any more. held: its only start time came while it was held.
export type TaskWaitBreak = WaitBreak | 'held';

export interface TaskRunRow {
  run_id: string;
  task_id: string;
  thread_id: string;

  // What the task was given as the run opened. A one-off works by it to the end, and an ongoing task by
  // what the task has now.
  definition_event_id: string;
  definition: string;
  state: 'open' | RunOutcome;
  limit_turns: number | null;
  limit_dollars: number | null;
  used_turns: number;
  used_dollars: number;

  // The meter the run reached, or null while each has room.
  limit_meter: RunMeter | null;
  reply_event_id: string | null;

  // Where that reply stands in the log, or null.
  reply_seq: number | null;

  // The event that says why it failed, or null.
  failure_event_id: string | null;
  opened_seq: number;
  opened_at_ms: number;
  ended_at_ms: number | null;

  // When it last opened, sent a request, replied, asked or ended.
  last_active_at_ms: number;

  // The trigger that started it, or null for a message or the task's own making, with when that was due
  // and whether it came late.
  started_on: string | null;
  due_at_ms: number | null;
  is_late: 0 | 1;

  // 1 once an answer came to it past the limit on wakes, until something wakes it.
  has_unheard: 0 | 1;

  // 1 while it waits for the user's answer to the card of its task.
  is_card_held: 0 | 1;

  // 1 once the task that started this one stopped waiting for it.
  is_unawaited: 0 | 1;

  // 1 once what the model read on the run's thread was erased, after the thread ended.
  is_transcript_erased: 0 | 1;
}

// How a task ended. ended: it ended itself. skipped: its only time came while it was held.
export type TaskEndState = 'done' | 'failed' | 'stopped' | 'ended' | 'skipped';

type RunOutcome = 'done' | 'failed' | 'stopped';

// no-price: the run has a dollar limit, and its model has no price to count with. limits-damaged: the
// user's stored limits can't be read.
export type RunMeter = LimitMeter | 'no-price' | 'limits-damaged';

// What the user must do to let a task go on, as a text says it.
export interface OwnerClauses {
  readonly raises: string;
  readonly chooses: string;
  readonly sets: string;
  readonly must: string;
}

// A start that tasks let go: what the task waits for came while it was held, or worked.
interface TaskSkippedRow {
  event_id: string;
  task_id: string;
  wait_id: string;
  at_ms: number;
  reason: 'held' | 'working';
}

// Each wait a task has had, so its late times still show once the wait is over.
interface TaskWaitRow {
  wait_id: string;
  task_id: string;
}

// An open question of a run. asked is a task's ID, or the thread that hears reports.
export interface TaskAskRow {
  run_id: string;
  task_id: string;
  asked: string;

  // JSON: the key that each message with the question was delivered under, the oldest first.
  message_keys: string;

  // Where the newest of those messages stands in the log.
  asked_seq: number;
  since_ms: number;
}

// A message that a task's next start reads.
export interface TaskKeptRow {
  event_id: string;
  seq: number;
  task_id: string;
  from_task_id: string | null;
  sent_by: 'task' | 'thread' | 'user';

  // null for the user.
  from_thread_id: string | null;
  actor_id: string;

  // The action that sent it, or null for news that nixie itself gives.
  action_id: string | null;
  at_ms: number;
}

interface TaskUnwokenRow {
  message_id: string;
  event_id: string;
  task_id: string;
}

export interface TaskChangeRow {
  change_id: string;
  seq: number;
  task_id: string;
  kind: 'scheduled' | 'changed' | 'removed';
  actor_id: string;
  at_ms: number;

  // Whether a trigger started the task before or after it.
  is_on_trigger: 0 | 1;

  // The task's definition with it, and before it, which is null for a new task.
  definition_event_id: string;
  before_event_id: string | null;
  before_definition: string | null;
  is_undone: 0 | 1;
}

export interface TasksTables extends SettingsTables<'tasks', 'settings'> {
  tasks_tasks: TaskItemRow;
  tasks_runs: TaskRunRow;
  tasks_skipped: TaskSkippedRow;
  tasks_waits: TaskWaitRow;
  tasks_asks: TaskAskRow;
  tasks_kept: TaskKeptRow;
  tasks_unwoken: TaskUnwokenRow;
  tasks_changes: TaskChangeRow;
  tasks_ancestors: TaskAncestorRow;
  tasks_pending: TaskPendingRow;
}

export interface TasksScope {
  readonly name: 'tasks';
  readonly tables: TasksTables;
  readonly subjects: 'tasks.task' | 'tasks.run' | 'tasks.settings';
}
