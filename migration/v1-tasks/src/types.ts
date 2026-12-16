import type { Refusal } from '@heynixie/v1-import/extension';

// The v1 rows the tasks importer reads, from the stopped source's private copy.

export interface V1TaskRow {
  readonly task_id: string;
  readonly is_conversation: number;

  // ready, running, waiting, paused, stopped, failed, done or closed.
  readonly state: string;
  readonly definition_id: string | null;
  readonly created_sequence: number;
  readonly read_cursor: number;
}

interface V1RunRow {
  readonly task_id: string;
  readonly ended_sequence: number | null;
}

interface V1MessageRow {
  readonly to_task: string;
  readonly sent_sequence: number;
}

interface V1WaitRow {
  readonly task_id: string;
  readonly wait_state: string;
}

interface V1TimerRow {
  readonly task_id: string;
  readonly fired_sequence: number | null;
  readonly withdrawn_sequence: number | null;
}

// A task definition's version: its form as JSON text.
export interface V1VersionRow {
  readonly definition_hash: string;
  readonly definition_id: string;
  readonly form: string;

  // The definition folder's files, as JSON text: path to text.
  readonly files: string;
}

// A trigger_definitions row that wakes a task. A null hash is a withdrawn trigger.
export interface V1TaskTriggerRow {
  readonly definition_id: string;
  readonly definition_hash: string | null;
  readonly trigger: string;

  // The watermark: slots after it are due.
  readonly after: number;
  readonly hold_slot: number | null;
}

export interface V1TaskSource {
  readonly tasks: readonly V1TaskRow[];
  readonly runs: readonly V1RunRow[];
  readonly messages: readonly V1MessageRow[];
  readonly waits: readonly V1WaitRow[];
  readonly timers: readonly V1TimerRow[];
  readonly versions: readonly V1VersionRow[];
  readonly triggers: readonly V1TaskTriggerRow[];

  // The definitions a fire key names, so a one-shot that fired is known as spent.
  readonly firedDefinitionIDs: ReadonlySet<string>;
}

// One armed task schedule, as the job it becomes.
export interface PlannedJob {
  readonly definitionID: string;

  // The v1 task the job ran as, whose ID the job keeps, or null when it never ran.
  readonly taskID: string | null;
  readonly name: string;
  readonly brief: string;
  readonly tools: readonly string[];
  readonly trigger: unknown;
  readonly afterMs: number;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface TaskPlan {
  readonly jobs: readonly PlannedJob[];
  readonly refusals: readonly Refusal[];
  readonly excluded: readonly Excluded[];
}
