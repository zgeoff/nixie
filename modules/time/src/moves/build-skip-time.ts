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
import type { MovePorts } from './types.ts';
import { waitIDField } from './wait-id-field.ts';

const skipInput = z.strictObject({ waitID: waitIDField });

const skipOutput = z.strictObject({
  skippedAtMs: field.time(),
  nextAtMs: z.array(field.time()),
});

export function buildSkipTime(
  ports: MovePorts,
): Operation<TimeScope, z.infer<typeof skipInput>, z.infer<typeof skipOutput>, TargetRefusal> {
  return {
    description:
      'Drops the next time of a wait that repeats, and returns the time it dropped, as ' +
      'skippedAtMs, and the next 3 times, as nextAtMs. The times after it still come. Use it when ' +
      '{{ owner.name }} wants to skip one time, such as a class on a holiday. To move the next time ' +
      'instead, use time_postpone. A wait for one time, and one that has stopped, comes back as ' +
      'refused.',
    input: skipInput,
    content: [],
    output: skipOutput,
    refusal: targetRefusalSchema,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const found = await readMovedTimer(tx, ports, input.waitID, tx.action);

      return found.kind === 'refused' ? found : undefined;
    },
    sources: () => [],
    impact: (input) => toMoveImpact(input.waitID),
    describe: async (input, tx) => ({
      sentence: 'Skip the next time',
      fields: await readTimeFields(tx, ports, input.waitID),
    }),
    apply: async (tx, input) => {
      const found = await readMovedTimer(tx, ports, input.waitID, tx.action);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      const skipped = await ports.due.skip(tx.wired, found.timerKey);

      if (skipped.kind === 'not-pending') {
        return refuse(NO_NEXT_TIME);
      }

      await tx.withdrawQuestions({ type: TIMER_SUBJECT_TYPE, id: input.waitID });

      return done({
        skippedAtMs: skipped.skippedMs,
        nextAtMs: [...(await ports.due.readNext(tx.wired, found.timerKey, SHOWN_TIMES))],
      });
    },
  };
}
