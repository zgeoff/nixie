import { parseTrigger } from '@heynixie/timers';
import { z } from 'zod';
import { briefField } from './brief-field.ts';
import { limitsField } from './limits-field.ts';
import { nameField } from './name-field.ts';
import { toolsField } from './tools-field.ts';

const SCHEDULE_DESCRIPTION =
  'A repeat, such as { "repeat": { "frequency": "daily", "at": ["09:00"] } }. ' +
  'frequency is minutely, hourly, daily, weekly, monthly or yearly; at lists local ' +
  'times; byDay lists weekdays such as "mon"; interval skips periods. hours limits an ' +
  'hourly repeat to part of the day, such as { "from": "09:00", "until": "17:00" }. ' +
  'idleMinutes, with hours, holds each run until the conversation has been quiet that many ' +
  'minutes, 1 to 720, and skips the run if the hours end first. ' +
  'zone is an IANA zone, or owner (the default). catchUp is once (the default) or ' +
  'skip, for runs missed while the assistant was off. Runs come at least 5 minutes apart.';

// Exactly one of at or schedule, read by the trigger parser. A schedule takes the repeat shape: the
// v1 shape comes in only through an import.
export const scheduleTaskInput = z
  .object({
    name: nameField.describe('A short label, up to 120 characters.'),
    brief: briefField.describe(
      'Everything each run needs to do the work, since it sees nothing else.',
    ),
    tools: toolsField
      .optional()
      .describe('The tools each run may use, by name, as tasks_start takes them.'),
    context: z
      .enum(['fresh', 'continuing'])
      .optional()
      .describe(
        'continuing for runs that each go on from the last. Leave it out for fresh, where a run knows nothing of the ones before.',
      ),
    at: z.string().optional().describe('One time, as an ISO 8601 date and time with its offset.'),
    schedule: z.unknown().optional().meta({ type: 'object' }).describe(SCHEDULE_DESCRIPTION),
    limits: limitsField.optional(),
  })
  .superRefine((input, context) => {
    const issue = pickTriggerIssue(input.at, input.schedule);

    if (issue !== null) {
      context.addIssue({ code: 'custom', message: issue, input });
    }
  });

export type ScheduleTaskInput = z.infer<typeof scheduleTaskInput>;

function pickTriggerIssue(at: string | undefined, schedule: unknown): string | null {
  if ((at === undefined) === (schedule === undefined)) {
    return 'set exactly one of at, for one time, or schedule, to repeat';
  }

  const given = at === undefined ? { schedule } : { at };
  const trigger = parseTrigger(given);

  if (trigger.kind === 'invalid') {
    return trigger.issue;
  }

  if ('schedule' in trigger.input && !('repeat' in trigger.input.schedule)) {
    return 'set schedule.repeat, such as { frequency: "daily", at: ["09:00"] }';
  }

  return null;
}
