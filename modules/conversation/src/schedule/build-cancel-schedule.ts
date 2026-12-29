import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { readChangeableSchedule } from './read-changeable-schedule.ts';
import { readScheduleFields } from './read-schedule-fields.ts';
import { SCHEDULE_SUBJECT, scheduleIDField, scheduleRefusal } from './schedule-content.ts';
import { SCHEDULE_IMPACT } from './schedule-impact.ts';
import type { ScheduleOperation, SchedulePorts } from './types.ts';
import { writeScheduleCancelled } from './write-schedule-cancelled.ts';

const schema = z.strictObject({ scheduleID: scheduleIDField });

export function buildCancelSchedule(
  ports: Pick<SchedulePorts, 'readZone' | 'timers'>,
): ScheduleOperation<
  z.infer<typeof schema>,
  z.infer<typeof schema>,
  z.infer<typeof scheduleRefusal>
> {
  return {
    description:
      'Cancels future openings and returns the schedule ID. Use this when you need the schedule to stop opening fresh threads. Threads it already opened keep going.',
    toolName: 'threads_cancel_schedule',
    content: [],
    input: schema,
    output: schema,
    refusal: scheduleRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    impact: (input) => ({
      ...SCHEDULE_IMPACT,
      uses: [{ type: SCHEDULE_SUBJECT, id: input.scheduleID }],
    }),
    check: async (input, tx) => {
      const found = await readChangeableSchedule(tx, input.scheduleID);

      return found.kind === 'refused' ? found : undefined;
    },
    describe: async (input, tx) => ({
      sentence: 'Cancel a thread schedule',
      fields: await readScheduleFields(tx, ports, input),
    }),
    apply: async (tx, input) => {
      const found = await readChangeableSchedule(tx, input.scheduleID);

      if (found.kind === 'refused') {
        return found;
      }

      await writeScheduleCancelled(tx, ports.timers, input.scheduleID);

      return done({ scheduleID: input.scheduleID });
    },
  };
}
