import type { JsonObject, Ref } from '@heynixie/core';
import { JOB_SUBJECT_TYPE, TIMER_TOPIC } from '../constants.ts';
import { parseTrigger } from '../schedule/parse/parse-trigger.ts';
import { parseTaskEvent } from '../state/parse-task-event.ts';
import type { JobScheduledOpen } from '../types.ts';
import { pickNextTimer } from './pick-next-timer.ts';
import { resolveZone } from './resolve-zone.ts';
import { toTriggerJson } from './to-trigger-json.ts';

export interface JobImportInput {
  readonly jobID: string;

  // The job's one task. An import passes the ID of the task the job ran as before, so its thread
  // goes on under the same ID.
  readonly taskID: string;
  readonly name: string;
  readonly brief: string;
  readonly tools: readonly string[];

  // A trigger in the repeat shape or the v1 shape, as plain JSON.
  readonly trigger: unknown;

  // Slots after this time are due: the last slot the job handled before the import.
  readonly afterMs: number;

  // The zone of a schedule whose zone is owner, or null to refuse such a schedule.
  readonly ownerZone: string | null;
}

export interface JobImportTimer {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;
  readonly payload: JsonObject;
}

export type JobImport =
  | {
      readonly kind: 'planned';
      readonly scheduled: {
        readonly kind: 'tasks.scheduled';
        readonly subject: Ref;
        readonly open: JsonObject;
        readonly payload: JsonObject;
      };

      // The scheduling timer of the job's next slot, or null when no slot is left.
      readonly timer: JobImportTimer | null;
    }
  | { readonly kind: 'invalid'; readonly issue: string };

// The event that schedules a job as a live install would, and the timer of its next slot. An
// import can't fingerprint, so an imported job's digests name the job instead, and a later
// schedule of the same name and brief adds a second job.
export function buildJobImport(input: JobImportInput): JobImport {
  const parsed = parseTrigger(input.trigger);

  if (parsed.kind === 'invalid') {
    return { kind: 'invalid', issue: parsed.issue };
  }

  const trigger = parsed.input;
  const isOwnerZone = 'schedule' in trigger && trigger.schedule.zone === 'owner';

  if (isOwnerZone && input.ownerZone === null) {
    return { kind: 'invalid', issue: "the schedule reads in the owner's zone, and none was given" };
  }

  const zone = resolveZone(trigger, input.ownerZone ?? 'UTC');
  const slot = pickNextTimer({ jobID: input.jobID, trigger, afterMs: input.afterMs, zone });

  const open: JobScheduledOpen = {
    taskID: input.taskID,
    nameDigest: `imported:${input.jobID}:name`,
    briefDigest: `imported:${input.jobID}:brief`,
    tools: input.tools,
    trigger,
    afterMs: input.afterMs,
    armed: { key: slot?.key ?? null, dueAtMs: slot?.dueAtMs ?? null },
  };

  const openJson = {
    ...open,
    tools: [...open.tools],
    trigger: toTriggerJson(trigger),
    armed: { ...open.armed },
  };

  const checked = parseTaskEvent('tasks.scheduled', openJson);

  if (checked.kind === 'invalid') {
    return { kind: 'invalid', issue: checked.issue };
  }

  return {
    kind: 'planned',
    scheduled: {
      kind: 'tasks.scheduled',
      subject: { type: JOB_SUBJECT_TYPE, id: input.jobID },
      open: openJson,
      payload: { name: input.name, brief: input.brief },
    },
    timer:
      slot === null
        ? null
        : {
            key: slot.key,
            topic: TIMER_TOPIC,
            dueAtMs: slot.dueAtMs,
            payload: { jobID: input.jobID },
          },
  };
}
