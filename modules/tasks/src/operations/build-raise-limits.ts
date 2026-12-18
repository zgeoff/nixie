import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import {
  CHANGES_TASKS,
  LIMIT_HOLD,
  RUN_SUBJECT_TYPE,
  TASK_SENDER,
  TASK_SUBJECT_TYPE,
} from '../constants.ts';
import { raiseLimitsInput } from '../inputs/raise-limits-input.ts';
import { pickLimitRaise } from '../limits/pick-limit-raise.ts';
import { readLimitSettings } from '../settings/read-limit-settings.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TaskRuns } from '../thread/create-task-runs.ts';
import type { TasksScope } from '../types.ts';
import { readTaskFields } from './read-task-fields.ts';

const raised = z.object({
  kind: z.literal('raised'),
  limits: z.object({ turns: z.int().nullable(), dollars: z.number().nullable() }),
});

const raiseRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('not-held') }),
  z.object({ kind: z.literal('not-raised') }),
  z.object({ kind: z.literal('over-limit'), limit: z.enum(['turns', 'dollars']), max: z.number() }),
]);

const RAISED_TEXT = 'The owner raised your limits. Go on with the work.';

// Raises the limits of a run held at one, and the run goes on with what it already used. The
// distribution gives it to the owner's own client and to no model surface, so a limit never
// becomes a question.
export function buildRaiseLimits(
  runs: TaskRuns | null = null,
): Operation<
  TasksScope,
  z.infer<typeof raiseLimitsInput>,
  z.infer<typeof raised>,
  z.infer<typeof raiseRefusal>
> {
  return {
    description: "Raises the turn or dollar limit of a task's run that paused at one.",
    input: raiseLimitsInput,
    output: raised,
    refusal: raiseRefusal,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: "Raise a task's limits",
      fields: [
        ...(await readTaskFields(tx, input.taskID)),
        ...(input.turns === undefined ? [] : [{ label: 'Turns', value: String(input.turns) }]),
        ...(input.dollars === undefined
          ? []
          : [{ label: 'Dollars', value: String(input.dollars) }]),
      ],
    }),
    apply: async (tx, input) => {
      const row = await readTaskRow(tx, input.taskID);
      const settings = await readLimitSettings(tx);

      const plan = pickLimitRaise(
        {
          state: row?.state ?? null,
          limits: { turns: row?.limit_turns ?? null, dollars: row?.limit_dollars ?? null },
          max: settings.max,
        },
        input,
      );

      if (plan.kind !== 'raised' || row === null || row.run_id === null) {
        const refusal = plan.kind === 'raised' ? { kind: 'not-held' as const } : plan;

        return refuse(refusal);
      }

      const run = { type: RUN_SUBJECT_TYPE, id: row.run_id } as const;

      const raisedEvent = await tx.append({
        kind: 'tasks.limits-raised',
        subject: run,
        clear: { runID: row.run_id, limits: { ...plan.limits } },
      });

      // The note wakes the run's thread, which has no other message to open its next turn.
      await tx.append({
        kind: 'tasks.delivered',
        subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
        clear: {
          key: `raise:${raisedEvent.eventID}`,
          sender: TASK_SENDER,
          source: { ...run },
          state: 'sent',
        },
        payload: { text: RAISED_TEXT },
      });

      if (runs !== null) {
        await tx.release(run, LIMIT_HOLD);
        await runs.note(tx, row.task_id, `raise:${raisedEvent.eventID}`, RAISED_TEXT);
      }

      return done({ kind: 'raised', limits: plan.limits } as const);
    },
  };
}
