import type { Refusal } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { collectKeptTasks } from './collect-kept-tasks';
import { collectAccountPins } from './definition/collect-account-pins';
import { collectRestingVersions } from './definition/collect-resting-versions';
import { collectTurnedOffVersions } from './definition/collect-turned-off-versions';
import { parseForm } from './definition/parse-form';
import type { Form } from './definition/parse-form';
import { parseJson } from './definition/parse-json';
import { pickMemoryTools } from './tools/pick-memory-tools';
import { pickTools } from './tools/pick-tools';
import type {
  Excluded,
  PlannedTask,
  TaskPlan,
  ToolOptions,
  V1DefinitionChangeRow,
  V1StartedTaskRow,
  V1TaskRow,
  V1TaskSource,
  V1VersionRow,
} from './types';

export interface PlanOptions extends ToolOptions {
  // The zone a schedule in the owner's zone reads in, or null to refuse such a schedule.
  readonly ownerZone: string | null;
}

// Refuses v1 tasks that still work. An armed schedule becomes a task that counts from where v1 left off, an
// open task that only a message starts an ongoing one, and a turned-off definition a paused one. A task
// keeps the ID of the newest v1 task that it alone ran as.
export function collectTaskPlan(source: V1TaskSource, options: PlanOptions): TaskPlan {
  const refusals: Refusal[] = [];

  const excluded = new Map<string, Excluded>();

  const kept = collectKeptTasks(source);

  const keptIDs = new Set(kept.map((task) => task.task_id));

  const active = collectActiveTaskIDs(source).filter((id) => !keptIDs.has(id));

  if (active.length > 0) {
    const named = active.slice(0, 3).join(', ');
    const more = active.length > 3 ? ' and more' : '';

    refusals.push({
      code: 'task-active',
      detail: `${String(active.length)} v1 tasks are still at work (${named}${more}), and v2 replays no task mid-run. Let them finish or stop them in v1, stop v1, and import again.`,
    });
  }

  const armed = source.triggers.filter((trigger) => trigger.definition_hash !== null);
  const resting = collectRestingVersions(source);
  const turnedOff = collectTurnedOffVersions(source);
  const ongoingCount = armed.length + resting.length + turnedOff.length + kept.length;

  if (ongoingCount > 0 && options.taskTools === null) {
    refusals.push({
      code: 'tasks-not-installed',
      detail: `v1 holds ${String(ongoingCount)} tasks that go on in v2, and this nixie build has no tasks feature to hold them. Import with a build that has tasks.`,
    });
  }

  const tasks: PlannedTask[] = [];

  const carriedTaskIDs = new Set<string>();
  const usedHashes = new Set<string>();

  const picks = [
    ...armed.map((trigger) => ({
      hash: trigger.definition_hash ?? '',
      planned: pickTask(source, trigger, options),
    })),
    ...(options.taskTools === null
      ? []
      : [
          ...resting.map((version) => ({
            hash: version.definition_hash,
            planned: pickRestingTask(source, version, options),
          })),
          ...turnedOff.map((version) => ({
            hash: version.definition_hash,
            planned: pickTurnedOffTask(source, version, options),
          })),
          ...kept.map((task) => ({ hash: '', planned: pickKeptTask(source, task, options) })),
        ]),
  ];

  for (const pick of picks) {
    const planned = pick.planned;

    if (planned.kind === 'refused') {
      refusals.push(planned.refusal);
      continue;
    }

    tasks.push(planned.task);
    usedHashes.add(pick.hash);

    if (planned.task.v1TaskID !== null) {
      carriedTaskIDs.add(planned.task.v1TaskID);
    }
  }

  refusals.push(...collectUnreadRefusals(source, tasks));

  const codingTaskIDs = new Set(source.codingTasks.map((task) => task.task_id));

  for (const task of source.tasks) {
    const reason = pickTaskReason(task, carriedTaskIDs, codingTaskIDs);

    addExcluded(excluded, 'tasks', reason, 1);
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

  addExcluded(
    excluded,
    'task_definition_versions',
    'a definition version no imported task runs; its records stay in imported history',
    source.versions.filter((row) => !usedHashes.has(row.definition_hash)).length,
  );

  addExcluded(
    excluded,
    'task_definition_versions',
    'the definition version that a task converts from',
    source.versions.filter((row) => usedHashes.has(row.definition_hash)).length,
  );

  const offIDs = new Set(tasks.filter((task) => task.isOff).map((task) => task.definitionID));

  for (const trigger of source.triggers.filter((row) => row.definition_hash === null)) {
    const reason = offIDs.has(trigger.definition_id)
      ? 'the schedule of a turned-off task, which its paused task takes over'
      : 'a withdrawn task schedule; its records stay in imported history';

    addExcluded(excluded, 'trigger_definitions', reason, 1);
  }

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
  const openRuns = source.runs.filter((run) => run.ended_sequence === null);

  // v1 keeps one run open for as long as a coding task works with its session.
  const following = new Set(
    source.codingTasks.filter((task) => task.is_open).map((task) => task.task_id),
  );

  const busy = new Set([
    ...source.waits.filter((wait) => wait.wait_state === 'open').map((wait) => wait.task_id),
    ...source.timers
      .filter((timer) => timer.fired_sequence === null && timer.withdrawn_sequence === null)
      .map((timer) => timer.task_id),
  ]);

  const running = new Set(openRuns.map((run) => run.task_id));

  return source.tasks
    .filter(
      (task) =>
        task.is_conversation === 0 &&
        !isOwnWork(task) &&
        (busy.has(task.task_id) ||
          ACTIVE_STATES.has(task.state) ||
          (!(task.state === 'waiting' && following.has(task.task_id)) &&
            (running.has(task.task_id) ||
              (task.definition_id === null && !ENDED_STATES.has(task.state))))),
    )
    .map((task) => task.task_id);
}

// v1 looks after itself with tasks that no one started, such as queue-check. It opens one at every start and
// never ends it, so an open one holds nothing back.
function isOwnWork(task: V1TaskRow): boolean {
  return task.is_conversation === 0 && task.definition_id === null && task.started_by === null;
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
  const form = version === undefined ? null : parseForm(version, 'time');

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

  const parsedTrigger = parseJson(trigger.trigger);
  const afterMs = pickAfterMs(parsedTrigger, trigger.after, source.keyDefinitionIDs.includes(id));

  return (
    pickTriggerRefusal(id, parsedTrigger, options.ownerZone) ??
    buildPick(source, { id, form, trigger: parsedTrigger, afterMs, isOff: false }, options)
  );
}

function refuse(code: string, detail: string): TaskPick {
  return { kind: 'refused', refusal: { code, detail } };
}

// A one-shot keeps its watermark, so one that fired is spent from its own time.
function pickAfterMs(trigger: unknown, after: number, hasFired: boolean): number {
  const atMs = pickOnlyTimeMs(trigger);

  return atMs !== null && hasFired ? Math.max(after, atMs) : after;
}

// The time of a trigger that comes once, or null for one that repeats.
function pickOnlyTimeMs(trigger: unknown): number | null {
  const at = isRecord(trigger) ? trigger['at'] : undefined;

  return typeof at === 'string' ? Date.parse(at) : null;
}

function pickTriggerRefusal(
  id: string,
  trigger: unknown,
  ownerZone: string | null,
): TaskPick | null {
  if (ownerZone === null && isOwnerZoneTrigger(trigger)) {
    return refuse(
      'task-zone-missing',
      `the task schedule ${id} runs in the owner's zone, and the import was given none. Give the owner's zone (nixie-v1-import reads NIXIE_OWNER_ZONE), the same zone nixie start runs with, and import again.`,
    );
  }

  return isTriggerShape(trigger)
    ? null
    : refuse(
        'task-trigger-unsupported',
        `the task schedule ${id} has a trigger v2 can't read: give it at or schedule. Change it in v1, stop v1, and import again.`,
      );
}

function isOwnerZoneTrigger(trigger: unknown): boolean {
  return (
    isRecord(trigger) && isRecord(trigger['schedule']) && trigger['schedule']['zone'] === 'owner'
  );
}

// A one-time trigger at a time, or a schedule. tasks.create checks the rest in the conversion
// window.
function isTriggerShape(trigger: unknown): boolean {
  if (!isRecord(trigger) || Object.keys(trigger).length !== 1) {
    return false;
  }

  return typeof trigger['at'] === 'string' || isRecord(trigger['schedule']);
}

interface Found {
  readonly id: string;
  readonly form: Form;
  readonly trigger: unknown;
  readonly afterMs: number;
  readonly isOff: boolean;
}

function buildPick(source: V1TaskSource, found: Found, options: PlanOptions): TaskPick {
  const id = found.id;
  const form = found.form;
  const tools = pickTools(form.tools, options);

  if (tools.kind === 'unknown') {
    return refuse(
      'task-tools-unknown',
      `the task ${id} uses tools v2 has no match for: ${tools.unknown.join(', ')}. Take them out of the definition in v1, stop v1, and import again.`,
    );
  }

  const memoryTools = pickMemoryTools(form, options);
  const hasOwnNotes = found.trigger !== null && memoryTools.canWriteOwnNotes;
  const operations = [...new Set([...tools.operations, ...memoryTools.operations])];
  const task = findNewestTask(source.tasks, id);
  const change = source.changes.find((row) => row.definition_id === id && row.state === 'in_force');

  // One that a message starts opens with what it heard, read or not.
  const unread =
    found.isOff && found.trigger !== null && task !== undefined
      ? countUnread(source, [task.task_id])
      : 0;

  return {
    kind: 'planned',
    task: {
      definitionID: id,
      v1TaskID: task?.task_id ?? null,
      name: form.name,
      brief: form.brief,
      tools: operations,
      model: form.model,
      skills: form.skills,
      isOff: found.isOff,
      isOngoing: form.isOngoing,
      context: { persona: form.hasPersona, memory: form.memory !== 'none' },
      report: form.report,
      hasOwnNotes,
      dropped: [
        ...memoryTools.dropped,
        ...(memoryTools.canWriteOwnNotes && !hasOwnNotes
          ? ["writing the assistant's own notes, which v2 gives only to a task with a trigger"]
          : []),
        ...form.dropped,
        ...(unread === 0
          ? []
          : [
              `${String(unread)} ${unread === 1 ? 'message' : 'messages'} it had not read, which only imported history keeps`,
            ]),
      ],
      accountPins: collectAccountPins(form, source.connections),
      trigger: found.trigger,
      afterMs: found.afterMs,
      definedBy: pickDefinedBy(change?.caller),
    },
  };
}

function findNewestTask(tasks: readonly V1TaskRow[], definitionID: string): V1TaskRow | undefined {
  return tasks
    .filter((task) => task.is_conversation === 0 && task.definition_id === definitionID)
    .toSorted((first, second) => first.created_sequence - second.created_sequence)
    .at(-1);
}

function countUnread(source: V1TaskSource, taskIDs: readonly (string | null)[]): number {
  const cursors = new Map(source.tasks.map((task) => [task.task_id, task.read_cursor]));

  return source.messages.filter(
    (message) =>
      taskIDs.includes(message.to_task) &&
      message.sent_sequence > (cursors.get(message.to_task) ?? 0),
  ).length;
}

// v1 records the assistant's own definitions with the caller conversation.
function pickDefinedBy(caller: string | undefined): PlannedTask['definedBy'] {
  if (caller === 'conversation') {
    return 'assistant';
  }

  return caller === 'owner' ? 'owner' : null;
}

// A definition that no time starts, which a message starts in v2 too.
function pickRestingTask(
  source: V1TaskSource,
  version: V1VersionRow,
  options: PlanOptions,
): TaskPick {
  const id = version.definition_id;
  const form = parseForm(version, 'message');

  return form === null
    ? refuse(
        'task-definition-missing',
        `v1 can't read the definition of the open task ${id}. Stop the task in v1, stop v1, and import again.`,
      )
    : buildPick(source, { id, form, trigger: null, afterMs: 0, isOff: false }, options);
}

// v1 armed no schedule for a turned-off definition, so its form alone says when it ran. It counts from the
// time v1 last handled, or from v1's end when it never had a schedule, so no time from before comes due.
function pickTurnedOffTask(
  source: V1TaskSource,
  version: V1VersionRow,
  options: PlanOptions,
): TaskPick {
  const id = version.definition_id;
  const stored = parseJson(version.form);
  const trigger: unknown = isRecord(stored) ? (stored['trigger'] ?? null) : null;
  const startsOn = trigger === null ? 'message' : 'time';
  const form = parseForm(version, startsOn);

  if (form === null) {
    return refuse(
      'task-definition-missing',
      `v1 can't read the turned-off definition ${id}. Remove it in v1, stop v1, and import again.`,
    );
  }

  if (trigger === null) {
    return buildPick(source, { id, form, trigger, afterMs: 0, isOff: true }, options);
  }

  const row = source.triggers.find((one) => one.definition_id === id);

  const afterMs = Math.min(
    row?.after ?? source.headAtMs,

    // Its only time never ran, so it stays ahead of where the task counts from.
    (pickOnlyTimeMs(trigger) ?? Infinity) - 1,
  );

  return (
    pickTriggerRefusal(id, trigger, options.ownerZone) ??
    buildPick(source, { id, form, trigger, afterMs, isOff: true }, options)
  );
}

// A started task goes on as its own v1 task, with what its creation gave it. It comes over as yours, since
// you kept it open, so no card stands in for it and what it heard has a task to go to.
function pickKeptTask(
  source: V1TaskSource,
  task: V1StartedTaskRow,
  options: PlanOptions,
): TaskPick {
  const id = task.task_id;
  const stored = parseJson(task.options);
  const given = isRecord(stored) ? stored : {};

  const form = parseForm(
    {
      definition_hash: '',
      definition_id: id,
      form: JSON.stringify({ ...given, connections: given['connectionPins'], name: '', brief: '' }),
      files: '{}',
    },
    'message',
  );

  if (form === null) {
    return refuse(
      'task-definition-missing',
      `v1 can't read what the open task ${id} was started with. Stop the task in v1, stop v1, and import again.`,
    );
  }

  const found = { id, form, trigger: null, afterMs: 0, isOff: false };
  const pick = buildPick(source, found, options);

  return pick.kind === 'refused'
    ? pick
    : { kind: 'planned', task: { ...pick.task, v1TaskID: id, definedBy: 'owner' } };
}

// A message a scheduled task never read would be lost, since v2 starts the task's inbox empty.
function collectUnreadRefusals(source: V1TaskSource, tasks: readonly PlannedTask[]): Refusal[] {
  const unread = countUnread(
    source,
    tasks.filter((task) => !task.isOff && task.trigger !== null).map((task) => task.v1TaskID),
  );

  if (unread === 0) {
    return [];
  }

  return [
    {
      code: 'task-message-unread',
      detail: `${String(unread)} task messages wait unread for a scheduled task, and v2 would drop them. Let the task read them in its next v1 run, stop v1, and import again.`,
    },
  ];
}

function pickTaskReason(
  task: V1TaskRow,
  carriedTaskIDs: ReadonlySet<string>,
  codingTaskIDs: ReadonlySet<string>,
): string {
  if (task.is_conversation === 1) {
    return "the v1 conversation's own task row; v2's conversation needs none";
  }

  if (carriedTaskIDs.has(task.task_id)) {
    return 'the row of a task that goes on in v2; the task made from it takes its ID, and its runs stay in imported history';
  }

  if (codingTaskIDs.has(task.task_id)) {
    return "a coding session's task, which comes in with the coding sessions or stays out with them; its records stay in imported history";
  }

  if (isOwnWork(task)) {
    return "a task of v1's own, such as its check of the queue; v2 does its own work without one";
  }

  return task.definition_id === null
    ? 'an ended task; its work and report stay in imported history'
    : "a definition's earlier or unscheduled task; its runs stay in imported history";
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

function pickChangeReason(change: V1DefinitionChangeRow, tasks: readonly PlannedTask[]): string {
  return change.state === 'in_force' &&
    tasks.some((task) => task.definitionID === change.definition_id)
    ? "the change in force for an imported task; the task's first event names who made it"
    : 'a definition change no imported task runs; its records stay in imported history';
}
