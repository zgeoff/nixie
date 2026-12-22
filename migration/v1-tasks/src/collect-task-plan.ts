import { V1_SDK_PREFIX } from '@heynixie/v1-definitions';
import type { Refusal } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { collectDisabledNames } from './definition/collect-disabled-names';
import { collectDroppedSettings } from './definition/collect-dropped-settings';
import { parseJson } from './definition/parse-json';
import type {
  Excluded,
  PlannedTask,
  TaskPlan,
  V1DefinitionChangeRow,
  V1TaskRow,
  V1TaskSource,
  V1VersionRow,
} from './types';

interface TaskTool {
  readonly name: string;
  readonly operation: string;
}

export interface PlanOptions {
  // The tools a v2 task may hold, or null when the target has no tasks feature.
  readonly taskTools: readonly TaskTool[] | null;

  // The zone a schedule in the owner's zone reads in, or null to refuse such a schedule.
  readonly ownerZone: string | null;

  // The v2 tool name of each v1 tool that v2 renamed, by its v1 name without the SDK prefix, such as
  // reminder.set to reminders_set.
  readonly toolRenames: Readonly<Record<string, string>>;
}

// v1 tasks that still work are refused, never replayed. Each armed task schedule becomes a task,
// which counts its times from where v1 left off, and keeps the ID of the newest v1 task that schedule
// alone ran as. Everything else stays in imported history.
export function collectTaskPlan(source: V1TaskSource, options: PlanOptions): TaskPlan {
  const refusals: Refusal[] = [];

  const excluded = new Map<string, Excluded>();

  const active = collectActiveTaskIDs(source);

  if (active.length > 0) {
    const named = active.slice(0, 3).join(', ');
    const more = active.length > 3 ? ' and more' : '';

    refusals.push({
      code: 'task-active',
      detail: `${String(active.length)} v1 tasks are still at work (${named}${more}), and v2 replays no task mid-run. Let them finish or stop them in v1, stop v1, and import again.`,
    });
  }

  const armed = source.triggers.filter((trigger) => trigger.definition_hash !== null);

  if (armed.length > 0 && options.taskTools === null) {
    refusals.push({
      code: 'tasks-not-installed',
      detail: `v1 holds ${String(armed.length)} armed task schedules, and this nixie build has no tasks feature to run them. Import with a build that has tasks, or withdraw the schedules in v1, stop v1, and import again.`,
    });
  }

  const tasks: PlannedTask[] = [];

  const scheduledTaskIDs = new Set<string>();
  const usedHashes = new Set<string>();

  for (const trigger of armed) {
    const planned = pickTask(source, trigger, options);

    if (planned.kind === 'refused') {
      refusals.push(planned.refusal);
      continue;
    }

    tasks.push(planned.task);
    usedHashes.add(trigger.definition_hash ?? '');

    if (planned.task.v1TaskID !== null) {
      scheduledTaskIDs.add(planned.task.v1TaskID);
    }
  }

  refusals.push(...collectUnreadRefusals(source, scheduledTaskIDs));

  for (const task of source.tasks) {
    addExcluded(excluded, 'tasks', pickTaskReason(task, scheduledTaskIDs), 1);
  }

  addExcluded(
    excluded,
    'task_runs',
    "a task run's index row; the run stays in imported history",
    source.runs.length,
  );

  addExcluded(
    excluded,
    'task_messages',
    'a task message; it stays in imported history',
    source.messages.length,
  );

  addExcluded(
    excluded,
    'task_waits',
    'a settled wait; its records stay in imported history',
    source.waits.length,
  );

  addExcluded(
    excluded,
    'timers',
    'a fired or withdrawn task timer; its records stay in imported history',
    source.timers.length,
  );

  for (const change of source.changes) {
    addExcluded(excluded, 'runtime_task_definitions', pickChangeReason(change, tasks), 1);
  }

  const disabled = collectDisabledNames(source.versions, armed);

  for (const name of disabled) {
    addExcluded(
      excluded,
      'task_definition_versions',
      `the disabled definition "${name}"; v2 keeps no disabled task, so create it in v2 to use it again`,
      1,
    );
  }

  addExcluded(
    excluded,
    'task_definition_versions',
    'a definition version no imported task runs; its records stay in imported history',
    source.versions.filter((row) => !usedHashes.has(row.definition_hash)).length - disabled.length,
  );

  addExcluded(
    excluded,
    'task_definition_versions',
    "an armed schedule's definition version; its task converts from it",
    source.versions.filter((row) => usedHashes.has(row.definition_hash)).length,
  );

  addExcluded(
    excluded,
    'trigger_definitions',
    'a withdrawn task schedule; its records stay in imported history',
    source.triggers.length - armed.length,
  );

  const taskDefinitionIDs = new Set(source.triggers.map((trigger) => trigger.definition_id));

  addExcluded(
    excluded,
    'trigger_keys',
    "a task schedule's fire key; a converted task counts its times from v1's watermark instead",
    source.keyDefinitionIDs.filter((id) => taskDefinitionIDs.has(id)).length,
  );

  return { tasks, refusals, excluded: [...excluded.values()].filter((entry) => entry.rows > 0) };
}

const ACTIVE_STATES = new Set(['ready', 'running', 'paused']);
const ENDED_STATES = new Set(['stopped', 'failed', 'done', 'closed']);

function collectActiveTaskIDs(source: V1TaskSource): string[] {
  const busy = new Set([
    ...source.runs.filter((run) => run.ended_sequence === null).map((run) => run.task_id),
    ...source.waits.filter((wait) => wait.wait_state === 'open').map((wait) => wait.task_id),
    ...source.timers
      .filter((timer) => timer.fired_sequence === null && timer.withdrawn_sequence === null)
      .map((timer) => timer.task_id),
  ]);

  return source.tasks
    .filter(
      (task) =>
        task.is_conversation === 0 &&
        (busy.has(task.task_id) ||
          ACTIVE_STATES.has(task.state) ||
          (task.definition_id === null && !ENDED_STATES.has(task.state))),
    )
    .map((task) => task.task_id);
}

type TaskPick =
  | { readonly kind: 'planned'; readonly task: PlannedTask }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

function pickTask(
  source: V1TaskSource,
  trigger: V1TaskSource['triggers'][number],
  options: PlanOptions,
): TaskPick {
  const id = trigger.definition_id;

  if (trigger.hold_slot !== null) {
    return refuse(
      'task-trigger-held',
      `v1 snoozed a slot of the task schedule ${id}, and v2 has no snooze. Let the slot pass in v1, stop v1, and import again.`,
    );
  }

  const version = source.versions.find((row) => row.definition_hash === trigger.definition_hash);
  const form = version === undefined ? null : parseForm(version);

  if (form === null) {
    return refuse(
      'task-definition-missing',
      `the task schedule ${id} names a definition version v1 no longer stores, or can't read. Withdraw the schedule in v1, stop v1, and import again.`,
    );
  }

  const change = source.changes.find((row) => row.definition_id === id && row.state === 'in_force');

  if (change !== undefined && change.definition_hash !== trigger.definition_hash) {
    return refuse(
      'task-definition-mismatch',
      `v1's schedule of ${id} runs another version than the change in force for it (${change.change_id}). Start v1 so it arms the schedule from the change in force, stop v1, and import again.`,
    );
  }

  if (form.hasCallCaps) {
    return refuse(
      'task-call-caps-unported',
      `the task schedule ${id} caps how often a run may call each tool (maxCalls), and v2 has no call caps yet, so importing it would lift them. Take maxCalls out of the definition in v1, stop v1, and import again.`,
    );
  }

  const tools = pickTools(form.tools, options.taskTools ?? [], options.toolRenames);

  if (tools.kind === 'unknown') {
    return refuse(
      'task-tools-unknown',
      `the task schedule ${id} uses tools v2 has no match for: ${tools.unknown.join(', ')}. Take them out of the definition in v1, stop v1, and import again.`,
    );
  }

  const memoryTools = pickMemoryTools(form, options.taskTools ?? [], options.toolRenames);
  const parsedTrigger = parseJson(trigger.trigger);

  if (options.ownerZone === null && isOwnerZoneTrigger(parsedTrigger)) {
    return refuse(
      'task-zone-missing',
      `the task schedule ${id} runs in the owner's zone, and the import was given none. Give the owner's zone (nixie-v1-import reads NIXIE_OWNER_ZONE), the same zone nixie start runs with, and import again.`,
    );
  }

  const afterMs = pickAfterMs(parsedTrigger, trigger.after, source.keyDefinitionIDs.includes(id));

  if (!isTriggerShape(parsedTrigger)) {
    return refuse(
      'task-trigger-unsupported',
      `the task schedule ${id} has a trigger v2 can't read: give it at or schedule. Change it in v1, stop v1, and import again.`,
    );
  }

  const task = findNewestTask(source.tasks, id);

  return {
    kind: 'planned',
    task: {
      definitionID: id,
      v1TaskID: task?.task_id ?? null,
      name: form.name,
      brief: form.brief,
      tools: [...new Set([...tools.operations, ...memoryTools.operations])],
      isOngoing: form.isOngoing,
      context: { persona: form.hasPersona, memory: form.memory !== 'none' },
      limits: form.limits,
      dropped: [...memoryTools.dropped, ...form.dropped],
      hasDefaultReport: form.hasDefaultReport,
      trigger: parsedTrigger,
      afterMs,
      definedBy: pickDefinedBy(change?.caller),
    },
  };
}

function refuse(code: string, detail: string): TaskPick {
  return { kind: 'refused', refusal: { code, detail } };
}

type V1Memory = 'none' | 'read' | 'self_notes';

interface Form {
  readonly name: string;
  readonly brief: string;
  readonly tools: readonly string[] | undefined;
  readonly isOngoing: boolean;
  readonly hasPersona: boolean;
  readonly memory: V1Memory;
  readonly dropped: readonly string[];
  readonly hasDefaultReport: boolean;
  readonly limits: PlannedTask['limits'];
  readonly hasCallCaps: boolean;
}

// The brief a v1 run read: the form's brief, then the folder's instructions when it holds any.
function parseForm(version: V1VersionRow): Form | null {
  const form = parseJson(version.form);
  const files = parseJson(version.files);

  if (!isRecord(form) || !isRecord(files)) {
    return null;
  }

  const name = form['name'];
  const brief = form['brief'];
  const tools = form['tools'];

  if (typeof name !== 'string' || typeof brief !== 'string') {
    return null;
  }

  if (
    tools !== undefined &&
    !(Array.isArray(tools) && tools.every((tool) => typeof tool === 'string'))
  ) {
    return null;
  }

  const limits = parseLimits(form['limits']);

  if (limits === null) {
    return null;
  }

  const maxCalls = form['maxCalls'];
  const path = `tasks/${version.definition_id}/instructions.md`;
  const instructions = files[path];
  const body = typeof instructions === 'string' ? normalizeInstructions(instructions) : '';

  return {
    name,
    brief: body === '' ? brief : `${brief}\n\n${body}`,
    tools: tools?.filter((tool) => typeof tool === 'string'),
    isOngoing: form['context'] === 'continuing',
    hasPersona: form['persona'] !== 'none',
    memory: parseMemory(form['memory']),
    dropped: collectDroppedSettings(form),
    hasDefaultReport: form['report'] === undefined,
    limits,
    hasCallCaps: isRecord(maxCalls) && Object.keys(maxCalls).length > 0,
  };
}

// Each limit a v1 definition sets replaces the deployment's default, as v1 read it.
function parseLimits(value: unknown): PlannedTask['limits'] | null {
  if (value === undefined) {
    return {};
  }

  if (!isRecord(value)) {
    return null;
  }

  const turns = value['turns'];
  const dollars = value['dollars'];
  const isTurns = turns === undefined || (Number.isInteger(turns) && Number(turns) > 0);
  const isDollars = dollars === undefined || (typeof dollars === 'number' && dollars > 0);

  if (!isTurns || !isDollars) {
    return null;
  }

  return {
    ...(typeof turns === 'number' ? { turns } : {}),
    ...(typeof dollars === 'number' ? { dollars } : {}),
  };
}

// v1's own clean-up of a definition's instructions file.
function normalizeInstructions(text: string): string {
  return text
    .replace(/^\u{FEFF}/u, '')
    .replaceAll(/\r\n?/gu, '\n')
    .normalize('NFC')
    .replace(/\n+$/u, '');
}

// v1 gave a task no memory unless its definition asked for some.
function parseMemory(value: unknown): V1Memory {
  return value === 'read' || value === 'self_notes' ? value : 'none';
}

type PickedTools =
  | { readonly kind: 'operations'; readonly operations: readonly string[] }
  | { readonly kind: 'unknown'; readonly unknown: readonly string[] };

// v1 gave every task these, as task.list, task.message and task.report. A v2 task gets its own
// message tool and can't hold the tasks tools, so they carry over to nothing.
const V1_BASE_TOOLS = new Set(['task_list', 'task_message', 'task_report']);

// v1's tools for a definition that lists none, past the base tools.
const V1_DEFAULT_TOOLS = new Set(['time_now']);

// A listed v1 name matches the v2 tool of the same name once v1's SDK prefix and dots are gone, and
// gives its operation. A definition that lists no tools gets the v2 tools that match v1's default set, and no others.
function pickTools(
  listed: readonly string[] | undefined,
  taskTools: readonly TaskTool[],
  toolRenames: Readonly<Record<string, string>>,
): PickedTools {
  if (listed === undefined) {
    return {
      kind: 'operations',
      operations: taskTools
        .filter((tool) => V1_DEFAULT_TOOLS.has(tool.name))
        .map((tool) => tool.operation),
    };
  }

  const pairs = listed
    .map((v1Name) => ({ v1Name, bare: toBareToolName(v1Name) }))
    .filter((pair) => !V1_BASE_TOOLS.has(toV2ToolName(pair.bare)))
    .map((pair) => ({
      v1Name: pair.v1Name,
      operation: pickOperation(pair.bare, taskTools, toolRenames),
    }));

  const unknown = pairs.filter((pair) => pair.operation === null).map((pair) => pair.v1Name);

  return unknown.length > 0
    ? { kind: 'unknown', unknown }
    : {
        kind: 'operations',
        operations: [...new Set(pairs.flatMap((pair) => pair.operation ?? []))],
      };
}

function toBareToolName(v1Name: string): string {
  return v1Name.startsWith(V1_SDK_PREFIX) ? v1Name.slice(V1_SDK_PREFIX.length) : v1Name;
}

function toV2ToolName(bare: string): string {
  return bare.replaceAll(/[^a-zA-Z0-9_-]/gu, '_');
}

function pickOperation(
  bare: string,
  taskTools: readonly TaskTool[],
  toolRenames: Readonly<Record<string, string>>,
): string | null {
  const name = toolRenames[bare] ?? toV2ToolName(bare);

  return taskTools.find((tool) => tool.name === name)?.operation ?? null;
}

// v1's tools that only read, of those it kept with memory. Memory read gave a task all of them.
const V1_MEMORY_READ_TOOLS = [
  'memory.recall',
  'memory.list_unused',
  'moment.find',
  'moment.read',
  'proposal.list_pending',
];

// The tools that write, which self-notes gave past those. v1 gave memory.retopic too, whose work
// memory.edit does in v2.
const V1_SELF_NOTE_TOOLS = ['memory.remember', 'memory.edit', 'memory.retire'];

interface MemoryTools {
  readonly operations: readonly string[];
  readonly dropped: readonly string[];
}

// The v2 tools that match what the memory setting let a v1 task read on top of its own list. No
// definition listed these, so one with no match is reported and refuses nothing.
function pickMemoryTools(
  form: Form,
  taskTools: readonly TaskTool[],
  toolRenames: Readonly<Record<string, string>>,
): MemoryTools {
  if (form.memory === 'none') {
    return { operations: [], dropped: [] };
  }

  const pairs = V1_MEMORY_READ_TOOLS.map((v1Name) => ({
    v1Name,
    operation: pickOperation(v1Name, taskTools, toolRenames),
  }));

  const missing = pairs.filter((pair) => pair.operation === null).map((pair) => pair.v1Name);

  const listed = new Set(form.tools?.map((tool) => toV2ToolName(toBareToolName(tool))));

  // v1 held each write tool to self-notes unless the definition listed it by name, and v2 has no such
  // limit, so the task goes without it rather than write any memory item.
  const unheld =
    form.memory === 'self_notes'
      ? V1_SELF_NOTE_TOOLS.filter((v1Name) => !listed.has(toV2ToolName(v1Name)))
      : [];

  return {
    operations: pairs.flatMap((pair) => pair.operation ?? []),
    dropped: [
      ...(missing.length > 0
        ? [`the tools ${missing.join(', ')}, which v1 gave with memory and v2 has no match for`]
        : []),
      ...(unheld.length > 0
        ? [
            `the tools ${unheld.join(', ')}, which v1 let write only self-notes, since in v2 they write any memory item`,
          ]
        : []),
    ],
  };
}

function isOwnerZoneTrigger(trigger: unknown): boolean {
  return (
    isRecord(trigger) && isRecord(trigger['schedule']) && trigger['schedule']['zone'] === 'owner'
  );
}

// A one-shot keeps its watermark, so one that fired is spent from its own time.
function pickAfterMs(trigger: unknown, after: number, hasFired: boolean): number {
  const at: unknown =
    typeof trigger === 'object' && trigger !== null ? Reflect.get(trigger, 'at') : undefined;

  return typeof at === 'string' && hasFired ? Math.max(after, Date.parse(at)) : after;
}

// A one-time trigger at a time, or a schedule. tasks.create checks the rest in the conversion
// window.
function isTriggerShape(trigger: unknown): boolean {
  if (!isRecord(trigger) || Object.keys(trigger).length !== 1) {
    return false;
  }

  return typeof trigger['at'] === 'string' || isRecord(trigger['schedule']);
}

function findNewestTask(tasks: readonly V1TaskRow[], definitionID: string): V1TaskRow | undefined {
  return tasks
    .filter((task) => task.is_conversation === 0 && task.definition_id === definitionID)
    .toSorted((first, second) => first.created_sequence - second.created_sequence)
    .at(-1);
}

// v1 records the assistant's own definitions with the caller conversation.
function pickDefinedBy(caller: string | undefined): PlannedTask['definedBy'] {
  if (caller === 'conversation') {
    return 'assistant';
  }

  return caller === 'owner' ? 'owner' : null;
}

// A message a scheduled task never read would be lost, since v2 starts the task's inbox empty.
function collectUnreadRefusals(
  source: V1TaskSource,
  scheduledTaskIDs: ReadonlySet<string>,
): Refusal[] {
  const cursors = new Map(source.tasks.map((task) => [task.task_id, task.read_cursor]));

  const unread = source.messages.filter(
    (message) =>
      scheduledTaskIDs.has(message.to_task) &&
      message.sent_sequence > (cursors.get(message.to_task) ?? 0),
  );

  if (unread.length === 0) {
    return [];
  }

  return [
    {
      code: 'task-message-unread',
      detail: `${String(unread.length)} task messages wait unread for a scheduled task, and v2 would drop them. Let the task read them in its next v1 run, stop v1, and import again.`,
    },
  ];
}

function addExcluded(
  excluded: Map<string, Excluded>,
  table: string,
  reason: string,
  rows: number,
): void {
  const key = `${table}\n${reason}`;

  excluded.set(key, { table, reason, rows: (excluded.get(key)?.rows ?? 0) + rows });
}

function pickTaskReason(task: V1TaskRow, scheduledTaskIDs: ReadonlySet<string>): string {
  if (task.is_conversation === 1) {
    return "the v1 conversation's own task row; v2's conversation needs none";
  }

  if (scheduledTaskIDs.has(task.task_id)) {
    return "a scheduled task's row; the task made from it takes its ID, and its runs stay in imported history";
  }

  return task.definition_id === null
    ? 'an ended task; its work and report stay in imported history'
    : "a definition's earlier or unscheduled task; its runs stay in imported history";
}

function pickChangeReason(change: V1DefinitionChangeRow, tasks: readonly PlannedTask[]): string {
  return change.state === 'in_force' &&
    tasks.some((task) => task.definitionID === change.definition_id)
    ? "the change in force for an imported task; the task's first event names who made it"
    : 'a definition change no imported task runs; its records stay in imported history';
}
