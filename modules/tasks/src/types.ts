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

// The kind of question the assistant lists.
export type QuestionFamily = 'action' | 'skill' | 'rule_change' | 'mcp' | 'prompt';

// unpriced: a dollar-limited run's request that the prices couldn't cover, or whose answer did not
// say what it used.
export type LimitMeter = 'turns' | 'dollars' | 'unpriced';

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

  // Why nothing starts it, or null.
  wait_break: TaskWaitBreak | null;
  reply_event_id: string | null;
}

// Why a task's wait can't start it any more. held: its only start time came while it was held.
export type TaskWaitBreak = WaitBreak | 'held';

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

  // 1 once what the model read on the run's thread was erased, after the thread ended.
  is_transcript_erased: 0 | 1;
}

// How a task ended. ended: it ended itself. skipped: its only time came while it was held.
export type TaskEndState = 'done' | 'failed' | 'stopped' | 'ended' | 'skipped';

type RunOutcome = 'done' | 'failed' | 'stopped';

// no-price: the run has a dollar limit, and its model has no price to count with.
export type RunMeter = LimitMeter | 'no-price';

// What the user must do to let a task go on, as a text says it.
export interface OwnerClauses {
  readonly raises: string;
  readonly chooses: string;
  readonly must: string;
}

export interface TasksTables extends SettingsTables<'tasks', 'settings'> {
  tasks_tasks: TaskItemRow;
  tasks_runs: TaskRunRow;
}

export interface TasksScope {
  readonly name: 'tasks';
  readonly tables: TasksTables;
  readonly subjects: 'tasks.task' | 'tasks.run' | 'tasks.settings';
}
