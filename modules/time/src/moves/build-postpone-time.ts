import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { buildTimeReading } from '../build-time-reading.ts';
import { TIMER_SUBJECT_TYPE } from '../constants.ts';
import type { TimeScope } from '../types.ts';
import { SHOWN_TIMES } from './constants.ts';
import { pickPostponeRefusal, postponeRefusalSchema } from './pick-postpone-refusal.ts';
import type { PostponeRefused } from './pick-postpone-refusal.ts';
import { readMovedTimer } from './read-moved-timer.ts';
import type { MovedTimer } from './read-moved-timer.ts';
import { readTimeFields } from './read-time-fields.ts';
import { toMoveImpact } from './to-move-impact.ts';
import type { MovePorts } from './types.ts';
import { waitIDField } from './wait-id-field.ts';

const postponeInput = z.strictObject({
  waitID: waitIDField,
  untilMs: field
    .time()
    .describe(
      'When the next time should come instead, after that time and before the one after it.',
    ),
});

type PostponeInput = z.infer<typeof postponeInput>;

const postponeOutput = z.strictObject({ nextAtMs: z.array(field.time()) });

export function buildPostponeTime(
  ports: MovePorts,
): Operation<TimeScope, PostponeInput, z.infer<typeof postponeOutput>, PostponeRefused> {
  return {
    description:
      'Moves the next time of a wait that repeats to a later time, before the time after it, and ' +
      'returns the next 3 times, as nextAtMs. Use it when {{ owner.name }} says "later" to something that ' +
      'repeats. The schedule stays as it is. To drop the next time instead, use time_skip. A wait ' +
      'for one time, and one that has stopped, comes back as refused.',
    input: postponeInput,
    content: [],
    output: postponeOutput,
    refusal: postponeRefusalSchema,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const found = await readPostponedTimer(tx, ports, input, tx.action);

      return found.kind === 'refused' ? found : undefined;
    },
    sources: () => [],
    impact: (input) => toMoveImpact(input.waitID),
    describe: async (input, tx) => {
      const zone = await ports.readZone(tx.wired);
      const fields = await readTimeFields(tx, ports, input.waitID);

      return {
        sentence: 'Move the next time',
        fields: [
          ...fields,
          {
            label: 'New time',
            value: buildTimeReading(input.untilMs, zone).local,
            edit: { path: ['untilMs'], kind: 'time' },
          },
        ],
      };
    },
    expiresAtMs: (input) => input.untilMs,
    apply: async (tx, input) => {
      const found = await readPostponedTimer(tx, ports, input, tx.action);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      await ports.due.postpone(tx.wired, found.timerKey, input.untilMs);
      await tx.withdrawQuestions({ type: TIMER_SUBJECT_TYPE, id: input.waitID });

      return done({
        nextAtMs: [...(await ports.due.readNext(tx.wired, found.timerKey, SHOWN_TIMES))],
      });
    },
  };
}

type PostponedTimer =
  | Extract<MovedTimer, { readonly kind: 'found' }>
  | { readonly kind: 'refused'; readonly refusal: PostponeRefused };

// The timer whose next time can move to the time asked for, or the refusal to hand back.
async function readPostponedTimer(
  tx: ReadTx<TimeScope>,
  ports: MovePorts,
  input: PostponeInput,
  by: Pick<ActionOrigin, 'actor' | 'cause' | 'holds'>,
): Promise<PostponedTimer> {
  const found = await readMovedTimer(tx, ports, input.waitID, by);

  if (found.kind === 'refused') {
    return found;
  }

  const refusal = await ports.due.checkPostpone(tx.wired, found.timerKey, input.untilMs);

  if (refusal === null) {
    return found;
  }

  const zone = await ports.readZone(tx.wired);

  return { kind: 'refused', refusal: pickPostponeRefusal(refusal, zone) };
}
