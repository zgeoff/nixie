import type { Mismatch } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { TaskWait } from '../schedule/pick-wait-input';
import type { PlannedTask } from '../types';

// One v1 schedule the conversion carried over, with what its task must hold.
export interface ConvertedTask {
  readonly definitionID: string;

  // What the task was given: its tools' operations, and a trigger that it needs leave to wait for.
  readonly actions: readonly string[];
  readonly isOngoing: boolean;
  readonly context: { readonly persona: boolean; readonly memory: boolean };
  readonly model: string | null;
  readonly skills: readonly string[];

  // The IDs of the accounts it was given, or null for a task given each one that is on.
  readonly accounts: readonly string[] | null;
  readonly report: PlannedTask['report'];
  readonly hasOwnNotes: boolean;

  // null for a task that only a message starts.
  readonly wait: TaskWait | null;

  // The time v1 last handled the schedule, which a repeat counts from.
  readonly afterMs: number;

  // The v1 task ID the task keeps, or null when it has an ID of its own.
  readonly v1TaskID: string | null;
}

// One task in the staged log, with what each of its events says.
export interface StagedTask {
  readonly taskID: string;
  readonly clear: unknown;

  // What it waits for, one for each time a wait was set.
  readonly waits: readonly unknown[];

  // The time its repeat counts from, or null for one that waits for something else.
  readonly afterMs: number | null;
}

// Each converted schedule has exactly one task, holding its tools and what it waits for, and the
// staged log holds no task that the conversion didn't make. The operation that wrote the name and the
// brief checked them.
export function collectTaskMismatches(
  converted: ReadonlyMap<string, ConvertedTask>,
  staged: readonly StagedTask[],
): Mismatch[] {
  const mismatches: Mismatch[] = [];

  for (const task of staged) {
    if (!converted.has(task.taskID)) {
      mismatches.push({
        what: `task ${task.taskID}`,
        detail: 'the staged log holds a task that no v1 schedule converted to',
      });
    }
  }

  for (const [taskID, expected] of converted) {
    const what = `v1 task schedule ${expected.definitionID}`;
    const found = staged.filter((task) => task.taskID === taskID);
    const [task] = found;

    if (found.length !== 1 || task === undefined) {
      mismatches.push({
        what,
        detail: `the staged log creates its task ${String(found.length)} times, where it should once`,
      });

      continue;
    }

    const detail = pickContentMismatch(expected, task);

    if (detail !== null) {
      mismatches.push({ what, detail });
    }
  }

  return mismatches;
}

function pickContentMismatch(expected: ConvertedTask, task: StagedTask): string | null {
  const clear = isRecord(task.clear) ? task.clear : {};
  const definition = isRecord(clear['definition']) ? clear['definition'] : {};

  if (!isSameList(collectActionNames(definition['actions']), expected.actions)) {
    return "its task's tools differ from the v1 schedule's";
  }

  if (clear['isOngoing'] !== expected.isOngoing) {
    return expected.isOngoing
      ? 'its task starts afresh each time, where v1 kept its context'
      : 'its task keeps its context, where v1 started afresh each time';
  }

  const context = isRecord(definition['context']) ? definition['context'] : {};

  if (
    context['persona'] !== expected.context.persona ||
    context['memory'] !== expected.context.memory
  ) {
    return 'its task reads another persona or memory than v1 gave it';
  }

  if (definition['model'] !== expected.model) {
    return 'its task runs on another model than the conversion gave it';
  }

  const skills: readonly unknown[] = Array.isArray(definition['skills'])
    ? definition['skills']
    : [];

  if (!isSameList(skills, expected.skills)) {
    return 'its task holds other skills than the conversion gave it';
  }

  if (
    expected.accounts !== null &&
    !isSameList(collectAccountIDs(definition['accounts']), expected.accounts)
  ) {
    return 'its task holds other accounts than the conversion gave it';
  }

  if (definition['report'] !== expected.report) {
    return 'its task reports in another way than in v1';
  }

  if (definition['ownNotes'] !== expected.hasOwnNotes) {
    return "its task may write the assistant's own notes where v1 did not let it, or the other way round";
  }

  if (!isWaitListKept(expected.wait, task.waits)) {
    return 'its task waits for something else than the converted v1 schedule';
  }

  if (expected.wait?.on === 'time.repeats' && task.afterMs !== expected.afterMs) {
    return 'its task counts its times from another one than v1 last handled the schedule at';
  }

  return expected.v1TaskID === null || task.taskID === expected.v1TaskID
    ? null
    : "its task doesn't keep the ID of the v1 task it ran as";
}

function isSameList(stored: readonly unknown[], expected: readonly string[]): boolean {
  const names = stored.filter((name) => typeof name === 'string').toSorted();

  return (
    names.length === stored.length && JSON.stringify(names) === JSON.stringify(expected.toSorted())
  );
}

function collectActionNames(actions: unknown): readonly unknown[] {
  return Array.isArray(actions)
    ? actions.map((action: unknown) => (isRecord(action) ? action['name'] : action))
    : [];
}

function collectAccountIDs(accounts: unknown): readonly unknown[] {
  return Array.isArray(accounts)
    ? accounts.map((account: unknown) => (isRecord(account) ? account['id'] : account))
    : [];
}

function isWaitListKept(expected: TaskWait | null, stored: readonly unknown[]): boolean {
  const [wait] = stored;

  return expected === null
    ? stored.length === 0
    : stored.length === 1 && isWaitKept(expected, wait);
}

// The operation may fill defaults, so each field the conversion gave must be kept.
function isWaitKept(expected: TaskWait, stored: unknown): boolean {
  return (
    isRecord(stored) &&
    stored['on'] === expected.on &&
    isRecord(stored['match']) &&
    Object.entries(expected.match).every(
      ([key, value]) =>
        isRecord(stored['match']) && JSON.stringify(stored['match'][key]) === JSON.stringify(value),
    )
  );
}
