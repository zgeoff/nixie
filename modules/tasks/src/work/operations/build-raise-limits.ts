import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, RUN_SUBJECT_TYPE } from '../../constants.ts';
import { raiseLimitsInput } from '../../inputs/raise-limits-input.ts';
import { pickLimitRaise } from '../../limits/pick-limit-raise.ts';
import { pickReachedMeter } from '../../limits/pick-reached-meter.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import { describeSettingRefusal } from '../definition/describe-setting-refusal.ts';
import {
  LIMITS_DAMAGED,
  limitsDamagedRefusal,
  overLimitRefusal,
} from '../definition/setting-refusal.ts';
import { writeTaskWoken } from '../messages/write-task-woken.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { readNameFields } from './read-name-fields.ts';

const raised = z.object({
  kind: z.literal('raised'),
  limits: z.object({ turns: z.int().nullable(), dollars: z.number().nullable() }),
});

const raiseRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('not-held') }),
  z.object({ kind: z.literal('not-raised') }),

  // The run has used all of a limit that would still stand, so it could do no more.
  z.object({
    kind: z.literal('still-at-limit'),
    limit: z.enum(['turns', 'dollars']),
    used: z.number(),
  }),

  // The run waits for its model to have a price, which no limit gives it.
  z.object({ kind: z.literal('unpriced') }),
  overLimitRefusal,
  limitsDamagedRefusal,
]);

// Raises the limits of a run held at one, which goes on with what it already used. A raise that leaves
// it at a limit changes nothing, or it would send one more request first. The distribution gives this
// to the user's own client and to no model, so a limit never becomes a question.
export function buildRaiseLimits(
  parts: Pick<TaskParts, 'messages' | 'options'>,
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
    describeRefusal: describeRaiseRefusal,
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

      if (settings === null) {
        return refuse(LIMITS_DAMAGED);
      }

      if (run.limit_meter === 'no-price' || run.limit_meter === 'limits-damaged') {
        return refuse({ kind: 'unpriced' } as const);
      }

      const plan = pickLimitRaise(
        {
          limits: { turns: run.limit_turns, dollars: run.limit_dollars },
          max: settings.max,
        },
        input,
      );

      if (plan.kind !== 'raised') {
        return refuse(plan);
      }

      const used = { turns: run.used_turns, dollars: run.used_dollars };
      const reached = pickReachedMeter(used, plan.limits);

      if (reached !== null) {
        return refuse({ kind: 'still-at-limit', limit: reached, used: used[reached] } as const);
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
        value: { ownerName: toSentenceStart(parts.options.ownerName) },
        copies: [],
        wake: true,
      });

      await writeTaskWoken(tx, task);

      await tx.release(subject, LIMIT_HOLD_REASON);

      return done({ kind: 'raised', limits: plan.limits } as const);
    },
  };
}

type RaiseRefusal = z.infer<typeof raiseRefusal>;

function describeRaiseRefusal(refusal: RaiseRefusal): string {
  return match(refusal)
    .with({ kind: 'not-found' }, () => 'There is no task with that ID.')
    .with({ kind: 'not-held' }, () => 'The task is not at a limit.')
    .with({ kind: 'not-raised' }, () => 'That raises no limit of the task.')
    .with({ kind: 'still-at-limit' }, (one) => {
      const used = one.limit === 'turns' ? `${String(one.used)} turns` : `$${String(one.used)}`;

      return `The task has already used ${used}, so its limit must be higher than that.`;
    })
    .with(
      { kind: 'unpriced' },
      () => 'The task waits for its model to have a price, which no limit gives it.',
    )
    .otherwise((one) => describeSettingRefusal(one));
}
