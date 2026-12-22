import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, RUN_SUBJECT_TYPE } from '../../constants.ts';
import { raiseLimitsInput } from '../../inputs/raise-limits-input.ts';
import { pickLimitRaise } from '../../limits/pick-limit-raise.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { overLimitRefusal } from './create-refusal.ts';
import { readNameFields } from './read-name-fields.ts';

const raised = z.object({
  kind: z.literal('raised'),
  limits: z.object({ turns: z.int().nullable(), dollars: z.number().nullable() }),
});

const raiseRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('not-held') }),
  z.object({ kind: z.literal('not-raised') }),

  // The run waits for its model to have a price, which no limit gives it.
  z.object({ kind: z.literal('unpriced') }),
  overLimitRefusal,
]);

// Raises the limits of a run held at one, and the run goes on with what it already used. The
// distribution gives it to the user's own client and to no model, so a limit never becomes a
// question.
export function buildRaiseLimits(
  parts: Pick<TaskParts, 'messages'>,
): Operation<
  TasksScope,
  z.infer<typeof raiseLimitsInput>,
  z.infer<typeof raised>,
  z.infer<typeof raiseRefusal>
> {
  return {
    description: "Raises the turn or dollar limit of a task's run that is held at one.",
    input: raiseLimitsInput,
    output: raised,
    refusal: raiseRefusal,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: "Raise a task's limits",
      fields: [
        ...(await readNameFields(tx, input.taskID)),
        ...(input.turns === undefined ? [] : [{ label: 'Turns', value: String(input.turns) }]),
        ...(input.dollars === undefined
          ? []
          : [{ label: 'Dollars', value: String(input.dollars) }]),
      ],
    }),
    apply: async (tx, input) => {
      const task = await readTask(tx, input.taskID);
      const runs = await readOpenRuns(tx, input.taskID);
      const settings = await readLimitSettings(tx);

      if (task === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      const run = runs.find((one) => one.limit_meter !== null);

      if (run === undefined) {
        return refuse({ kind: 'not-held' } as const);
      }

      if (run.limit_meter === 'no-price') {
        return refuse({ kind: 'unpriced' } as const);
      }

      const plan = pickLimitRaise(
        {
          state: 'limited',
          limits: { turns: run.limit_turns, dollars: run.limit_dollars },
          max: settings.max,
        },
        input,
      );

      if (plan.kind !== 'raised') {
        return refuse(plan);
      }

      const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

      const kept = await tx.append({
        kind: TASK_KINDS.limitsRaised,
        subject,
        clear: { limits: { ...plan.limits } },
      });

      // The turn that reached the limit is over, so a message opens the next one.
      await parts.messages.deliver(tx.wired, run.thread_id, 'raised', {
        key: `raised/${kept.eventID}`,
        value: {},
        copies: [],
        wake: true,
      });

      await tx.release(subject, LIMIT_HOLD_REASON);

      return done({ kind: 'raised', limits: plan.limits } as const);
    },
  };
}
