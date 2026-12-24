import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { TIMER_SUBJECT_TYPE } from '../constants.ts';
import type { TimeScope } from '../types.ts';
import { SHOWN_TIMES } from './constants.ts';
import { NO_NEXT_TIME, readMovedTimer, targetRefusalSchema } from './read-moved-timer.ts';
import type { TargetRefusal } from './read-moved-timer.ts';
import { readTimeFields } from './read-time-fields.ts';
import { toMoveImpact } from './to-move-impact.ts';
import { triggerIDField } from './trigger-id-field.ts';
import type { MovePorts } from './types.ts';

const skipInput = z.strictObject({ triggerID: triggerIDField });

const skipOutput = z.strictObject({
  skippedAtMs: field.time(),
  nextAtMs: z.array(field.time()),
});

export function buildSkipTime(
  ports: MovePorts,
): Operation<TimeScope, z.infer<typeof skipInput>, z.infer<typeof skipOutput>, TargetRefusal> {
  return {
    description:
      'Drops the next time of a trigger that repeats, and returns the time it dropped and the next 3 times. Use it when {{ owner.name }} wants to skip one time, such as a class on a holiday. The times after it still come. To move the next time instead, use triggers_postpone. It refuses a trigger for one time, and one that has stopped.',
    toolName: 'triggers_skip',
    input: skipInput,
    content: [],
    output: skipOutput,
    refusal: targetRefusalSchema,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const found = await readMovedTimer(tx, ports, input.triggerID, tx.action);

      return found.kind === 'refused' ? found : undefined;
    },
    sources: () => [],
    impact: (input) => toMoveImpact(input.triggerID),
    describe: async (input, tx) => ({
      sentence: 'Skip the next time',
      fields: await readTimeFields(tx, ports, input.triggerID),
    }),
    apply: async (tx, input) => {
      const found = await readMovedTimer(tx, ports, input.triggerID, tx.action);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      const skipped = await ports.due.skip(tx.wired, found.timerKey);

      if (skipped.kind === 'not-pending') {
        return refuse(NO_NEXT_TIME);
      }

      await tx.withdrawQuestions({ type: TIMER_SUBJECT_TYPE, id: input.triggerID });

      return done({
        skippedAtMs: skipped.skippedMs,
        nextAtMs: [...(await ports.due.readNext(tx.wired, found.timerKey, SHOWN_TIMES))],
      });
    },
  };
}
