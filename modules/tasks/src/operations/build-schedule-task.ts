import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { JOB_SUBJECT_TYPE, MIN_GAP_MINUTES } from '../constants.ts';
import { parseScheduleTaskInput } from '../inputs/parse-schedule-task-input.ts';
import { resolveZone } from '../jobs/resolve-zone.ts';
import { toTriggerJson } from '../jobs/to-trigger-json.ts';
import { writeNextTimer } from '../jobs/write-next-timer.ts';
import { checkSchedule } from '../schedule/check-schedule.ts';
import type { Trigger } from '../schedule/types.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import type { ScheduleTaskInput, ScheduleTaskOutput, Timers, ToolSpec } from '../types.ts';
import { pickTaskTools } from './pick-task-tools.ts';

export interface ScheduleTaskPorts {
  readonly tools: readonly ToolSpec[];
  readonly timers: Timers;
  readonly ownerZone: string;
}

// Defines a job: a task's name, brief and tools, and when it runs. Each fire starts a task. The
// definition is the moment the owner's rules judge the job's tools, once; a fire asks nothing more.
export function buildScheduleTask(
  ports: ScheduleTaskPorts,
): Operation<ScheduleTaskInput, ScheduleTaskOutput> {
  const available = ports.tools.map((tool) => tool.name);

  return operation<ScheduleTaskInput, ScheduleTaskOutput>({
    parse: parseScheduleTaskInput,
    run(tx, input) {
      const picked = pickTaskTools(input.tools, available);

      if (picked.kind === 'unknown-tools') {
        return picked;
      }

      const nameDigest = tx.fingerprint(input.name);
      const briefDigest = tx.fingerprint(input.brief);
      const repeat = readScheduledRepeat(tx, nameDigest, briefDigest);

      if (repeat !== null) {
        return repeat;
      }

      const given: Trigger = 'at' in input ? { at: input.at } : { schedule: input.schedule };
      const checked = pickCheckedTrigger(given, tx.nowMs, ports.ownerZone);

      if (checked.kind !== 'ok') {
        return checked.refusal;
      }

      const jobID = tx.newID();
      const taskID = tx.newID();
      const trigger = checked.trigger;
      const zone = resolveZone(trigger, ports.ownerZone);
      const armed = writeNextTimer(tx, ports.timers, { jobID, trigger, afterMs: tx.nowMs, zone });

      tx.append({
        kind: 'tasks.scheduled',
        subject: { type: JOB_SUBJECT_TYPE, id: jobID },
        open: {
          taskID,
          nameDigest,
          briefDigest,
          tools: picked.tools,
          trigger: toTriggerJson(trigger),
          afterMs: tx.nowMs,
          armed: { ...armed },
        },
        payload: { name: input.name, brief: input.brief },
      });

      return {
        kind: 'scheduled',
        jobID,
        tools: picked.tools,
        nextFireAtMs: armed.dueAtMs,
        isRepeat: false,
      };
    },
  });
}

// A job with the same name and brief that is still scheduled, so a model that asks twice defines
// the job once.
function readScheduledRepeat(
  tx: WriteTx,
  nameDigest: string,
  briefDigest: string,
): ScheduleTaskOutput | null {
  const row = tx.get(
    `SELECT job_id, tools, next_fire_at_ms FROM tasks_jobs
      WHERE name_digest = ? AND brief_digest = ? AND state = 'scheduled'`,
    nameDigest,
    briefDigest,
  );

  const jobID = row?.['job_id'];
  const tools = row?.['tools'];
  const nextFireAtMs = row?.['next_fire_at_ms'];

  if (typeof jobID !== 'string' || typeof tools !== 'string') {
    return null;
  }

  return {
    kind: 'scheduled',
    jobID,
    tools: parseToolsColumn(tools),
    nextFireAtMs: typeof nextFireAtMs === 'number' ? nextFireAtMs : null,
    isRepeat: true,
  };
}

type CheckedTrigger =
  | { readonly kind: 'ok'; readonly trigger: Trigger }
  | { readonly kind: 'refused'; readonly refusal: ScheduleTaskOutput };

// A one-shot lies ahead of now. A schedule passes v1's check, which fills its start date.
function pickCheckedTrigger(trigger: Trigger, nowMs: number, ownerZone: string): CheckedTrigger {
  if ('at' in trigger) {
    return Date.parse(trigger.at) > nowMs
      ? { kind: 'ok', trigger }
      : { kind: 'refused', refusal: { kind: 'in-the-past', nowMs } };
  }

  if (!('repeat' in trigger.schedule)) {
    return { kind: 'ok', trigger };
  }

  const checked = checkSchedule(trigger.schedule, {
    nowMs,
    ownerZone,
    minGapMinutes: MIN_GAP_MINUTES,
  });

  if (checked.status === 'refused') {
    const refusal = { code: checked.code, path: checked.path, sentence: checked.sentence };

    return { kind: 'refused', refusal: { kind: 'refused', ...refusal } };
  }

  return { kind: 'ok', trigger: { schedule: checked.schedule } };
}
