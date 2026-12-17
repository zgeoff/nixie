import type { Mismatch } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { ScheduleInput } from './pick-schedule-input';

// One v1 schedule the conversion scheduled, with what its job must hold.
export interface ConvertedJob {
  readonly definitionID: string;
  readonly tools: readonly string[];
  readonly trigger: ScheduleInput;

  // The time v1 last handled the schedule, which the job counts its slots from.
  readonly afterMs: number;

  // The v1 task ID the job's task keeps, or null when it mints its own.
  readonly taskID: string | null;
}

// One tasks.scheduled event in the staged log, by the job it names.
export interface StagedJob {
  readonly jobID: string;
  readonly clear: unknown;
}

// Each converted schedule has exactly one scheduled job, holding its tools and its trigger, and the
// staged log schedules no job the conversion didn't make. Name and brief are sealed, so the check
// leaves them to the operation that wrote them.
export function collectJobMismatches(
  converted: ReadonlyMap<string, ConvertedJob>,
  staged: readonly StagedJob[],
): Mismatch[] {
  const mismatches: Mismatch[] = [];

  for (const job of staged) {
    if (!converted.has(job.jobID)) {
      mismatches.push({
        what: `tasks job ${job.jobID}`,
        detail: 'the staged log schedules a job that no v1 schedule converted to',
      });
    }
  }

  for (const [jobID, expected] of converted) {
    const what = `v1 task schedule ${expected.definitionID}`;
    const events = staged.filter((job) => job.jobID === jobID);
    const [event] = events;

    if (events.length !== 1 || event === undefined) {
      mismatches.push({
        what,
        detail: `the staged log schedules its job ${String(events.length)} times, where it should once`,
      });

      continue;
    }

    const detail = pickContentMismatch(expected, event.clear);

    if (detail !== null) {
      mismatches.push({ what, detail });
    }
  }

  return mismatches;
}

function pickContentMismatch(expected: ConvertedJob, clear: unknown): string | null {
  const tools = isRecord(clear) && Array.isArray(clear['tools']) ? clear['tools'] : null;

  if (tools === null || !isSameList(tools, expected.tools)) {
    return "its job's tools differ from the v1 schedule's";
  }

  const trigger = isRecord(clear) ? clear['trigger'] : undefined;

  if (!isTriggerKept(expected.trigger, trigger)) {
    return "its job's trigger differs from the converted v1 schedule";
  }

  if (!isRecord(clear) || clear['afterMs'] !== expected.afterMs) {
    return 'its job counts its slots from another time than v1 last handled the schedule';
  }

  return expected.taskID === null || clear['taskID'] === expected.taskID
    ? null
    : "its job's task doesn't keep the ID of the v1 task it ran as";
}

function isSameList(stored: readonly unknown[], expected: readonly string[]): boolean {
  const sorted = expected.toSorted();

  return (
    stored.length === sorted.length &&
    stored.every((name) => typeof name === 'string') &&
    JSON.stringify(stored.toSorted()) === JSON.stringify(sorted)
  );
}

// The operation fills defaults into a repeat, so each field the conversion gave must be kept.
function isTriggerKept(expected: ScheduleInput, stored: unknown): boolean {
  if (!isRecord(stored)) {
    return false;
  }

  if ('at' in expected) {
    return typeof stored['at'] === 'string' && Date.parse(stored['at']) === Date.parse(expected.at);
  }

  const schedule = stored['schedule'];

  if (!isRecord(schedule) || !isRecord(schedule['repeat'])) {
    return false;
  }

  const repeat = schedule['repeat'];

  return (
    schedule['zone'] === expected.schedule.zone &&
    schedule['catchUp'] === expected.schedule.catchUp &&
    JSON.stringify(schedule['hours']) === JSON.stringify(expected.schedule.hours) &&
    schedule['idleMinutes'] === expected.schedule.idleMinutes &&
    Object.entries(expected.schedule.repeat).every(
      ([key, value]) => JSON.stringify(repeat[key]) === JSON.stringify(value),
    )
  );
}
