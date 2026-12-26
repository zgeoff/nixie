import type { Refusal } from '@heynixie/v1-import/extension';

// The v1 rows the tasks importer reads, from the stopped source's private copy.

export interface V1TaskRow {
  readonly task_id: string;
  readonly is_conversation: number;

  // ready, running, waiting, paused, stopped, failed, done or closed.
  readonly state: string;
  readonly definition_id: string | null;

  // null once its definition is out of force, such as one that was deleted.
  readonly definition_hash: string | null;
  readonly created_sequence: number;
  readonly read_cursor: number;

  // The conversation or the task that started it. null for one that a definition runs as, and for v1's
  // own work, which has no definition either.
  readonly started_by: string | null;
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

// A runtime change of a task definition, made by the owner or by the assistant in the conversation.
export interface V1DefinitionChangeRow {
  readonly change_id: string;
  readonly definition_id: string;

  // add, change, remove or undo.
  readonly operation: string;
  readonly definition_hash: string | null;

  // conversation (the assistant) or owner.
  readonly caller: string;

  // in_force, adopted, superseded or retired.
  readonly state: string;
}

// The task of a coding session, which the coding importer brings in.
interface V1CodingTaskRow {
  readonly task_id: string;

  // Whether v1 still works with the session.
  readonly is_open: boolean;
}

// A task that someone started for one piece of work, with no definition.
export interface V1StartedTaskRow {
  readonly task_id: string;

  // What it was started with, as JSON text: its model, its tools and how it reports.
  readonly options: string;

  // Whether v1 closes it when it reports. You can keep one open.
  readonly is_disposable: boolean;
}

// What a task heard in v1 and last reported, as far as v1 still holds it.
export interface TaskStory {
  // null for a task that a definition runs as, whose form holds both.
  readonly name: string | null;
  readonly brief: string | null;
  readonly entries: readonly {
    readonly atMs: number;
    readonly from: string;
    readonly text: string;
  }[];
}

// An account that v1 connected to, which a definition names by its short ID.
interface V1ConnectionRow {
  readonly short_id: string;
  readonly connection_id: string;
}

export interface V1TaskSource {
  readonly connections: readonly V1ConnectionRow[];
  readonly tasks: readonly V1TaskRow[];
  readonly startedTasks: readonly V1StartedTaskRow[];
  readonly runs: readonly V1RunRow[];
  readonly messages: readonly V1MessageRow[];
  readonly waits: readonly V1WaitRow[];
  readonly timers: readonly V1TimerRow[];
  readonly versions: readonly V1VersionRow[];
  readonly triggers: readonly V1TaskTriggerRow[];
  readonly changes: readonly V1DefinitionChangeRow[];
  readonly codingTasks: readonly V1CodingTaskRow[];

  // The definition each fire key names, one per key, so a one-shot that fired is known as spent.
  readonly keyDefinitionIDs: readonly string[];

  // When v1 last wrote a record.
  readonly headAtMs: number;

  // The definitions that v1's folder last held, each at its version, or null when no record says.
  readonly folderTasks: readonly Pick<V1VersionRow, 'definition_id' | 'definition_hash'>[] | null;
}

export interface TaskTool {
  readonly name: string;
  readonly operation: string;
}

export interface ToolOptions {
  // The tools a v2 task may hold, or null when the target has no tasks feature.
  readonly taskTools: readonly TaskTool[] | null;

  // The v2 tool name of each v1 tool that v2 renamed, by its v1 name without the SDK prefix, such as
  // reminder.set to reminders_set.
  readonly toolRenames: Readonly<Record<string, string>>;
}

// The accounts that one tool of a task could use in v1.
export interface AccountPin {
  readonly tool: string;

  // null for a tool that could use any. An accountID is null when v1 holds no such account any more.
  readonly accounts:
    | readonly { readonly shortID: string; readonly accountID: string | null }[]
    | null;
}

export interface TaskAccounts {
  // The accounts that the task is given, or null for a task that v1 held to none, which gets each one
  // that is on.
  readonly accounts: readonly string[] | null;

  // What v1 held the task to and v2 can't, each as a phrase. A task with any arrives paused.
  readonly lostHolds: readonly string[];
}

// One armed task schedule, or one definition that is turned off or that only a message starts, as the task
// it becomes.
export interface PlannedTask {
  // The task's own ID for one that someone started, which no definition runs as. Its name and its brief
  // are empty until the conversion reads them from the staged history.
  readonly definitionID: string;

  // The newest v1 task the schedule ran as, or null when it never ran. The task keeps its ID when
  // no other schedule ran as it last.
  readonly v1TaskID: string | null;
  readonly name: string;
  readonly brief: string;

  // The operations of the tools v1 gave the task: those its definition listed, and those that its
  // memory setting brought.
  readonly tools: readonly string[];

  // The model its definition named, or null for the usual one.
  readonly model: string | null;

  // The skills its definition listed, by their v1 names.
  readonly skills: readonly string[];

  // Whether its definition was turned off, so the task arrives paused.
  readonly isOff: boolean;

  // true when v1 kept the task's context from one run to the next.
  readonly isOngoing: boolean;

  // Whether v1 gave the task the persona, and the memory its owner pinned.
  readonly context: { readonly persona: boolean; readonly memory: boolean };

  readonly report: 'wake' | 'next-turn' | 'none';

  // Whether it may write the assistant's own notes about itself.
  readonly hasOwnNotes: boolean;

  // What the v1 definition set and the import leaves out, each as a phrase for the report.
  readonly dropped: readonly string[];

  // The accounts that v1 held its tools to, or none for a task that v1 held to none.
  readonly accountPins: readonly AccountPin[];

  // null for one that only a message starts.
  readonly trigger: unknown;
  readonly afterMs: number;

  // Who put the definition in force at runtime, or null for one from the definitions folder.
  readonly definedBy: 'assistant' | 'owner' | null;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface TaskPlan {
  readonly tasks: readonly PlannedTask[];
  readonly refusals: readonly Refusal[];
  readonly excluded: readonly Excluded[];
}

// What became of one definition in the conversion window.
export interface ConversionOutcome {
  readonly list: 'applied' | 'pending' | 'unrepresentable';
  readonly detail: string;
  readonly taskID: string | null;
}
