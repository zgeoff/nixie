import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS } from '../constants.ts';
import { pickLimitSettings } from '../limits/pick-limit-settings.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import type { MeterChange, TasksScope } from '../types.ts';
import { writePricesFound } from '../work/runs/write-prices-found.ts';
import type { TaskParts } from '../work/types.ts';
import { limitSettingsView } from './limit-settings-view.ts';

const meterInput = z.strictObject({
  turns: z
    .int()
    .positive()
    .nullable()
    .optional()
    .describe('Turns, null for no limit, or left out to keep it.'),
  dollars: z
    .number()
    .positive()
    .nullable()
    .optional()
    .describe('Dollars, null for no limit, or left out to keep it.'),
});

const setLimitsInput = z.strictObject({
  default: meterInput.optional().describe('What a run uses on each meter it sets no limit for.'),
  max: meterInput.optional().describe('The most a run may ask for on each meter.'),
  base: z.int().nonnegative().optional().describe('The limits version the change was made from.'),
});

const setLimitsOutput = z.object({
  kind: z.enum(['applied', 'unchanged']),
  limits: limitSettingsView,
  version: z.int(),
});

const setLimitsRefusal = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('over-max'),
    limit: z.enum(['turns', 'dollars']),
    max: z.number(),
  }),
  z.object({ kind: z.literal('stale'), current: z.int() }),
]);

type SetLimitsRefusal = z.infer<typeof setLimitsRefusal>;

// Sets the owner's limits for task runs. A meter left out keeps its value, and null clears it, so
// a run has no limit on it. A default never passes its max. The distribution gives it to the owner's
// own client and to no model surface, so a model never changes the limits on its own runs.
export function buildSetLimits(
  parts: TaskParts,
): Operation<
  TasksScope,
  z.infer<typeof setLimitsInput>,
  z.infer<typeof setLimitsOutput>,
  SetLimitsRefusal
> {
  return {
    description:
      'Sets the default and the most each task run may use, in turns and in dollars. A meter left ' +
      'out keeps its limit, and null removes it.',
    input: setLimitsInput,
    output: setLimitsOutput,
    refusal: setLimitsRefusal,
    describeRefusal: describeSetLimitsRefusal,
    impact: () => CHANGES_TASKS,
    describe: (input) => ({
      sentence: 'Set the task limits',
      fields: [...describeMeters('Default', input.default), ...describeMeters('Most', input.max)],
    }),
    apply: async (tx, input) => {
      const current = await tasksSettings.read(tx);

      if (input.base !== undefined && input.base !== current.version) {
        return refuse({ kind: 'stale', current: current.version } as const);
      }

      const picked = pickLimitSettings(current.values.limits, input);

      if (picked.kind === 'over-max') {
        return refuse(picked);
      }

      const changed = await tasksSettings.change(
        tx,
        { limits: picked.limits },
        { base: current.version },
      );

      // A run that opened while the limits couldn't be read goes on under them now.
      await writePricesFound(tx, parts);

      return match(changed)
        .with({ kind: 'applied' }, { kind: 'unchanged' }, (result) =>
          done({ kind: result.kind, limits: result.values.limits, version: result.version }),
        )
        .with({ kind: 'stale' }, (result) =>
          refuse({ kind: 'stale', current: result.current } as const),
        )
        .with({ kind: 'invalid' }, (result) => {
          throw new Error(
            `checked task limits failed the settings schema: ${result.issues.map((issue) => issue.message).join('; ')}`,
          );
        })
        .exhaustive();
    },
  };
}

function describeSetLimitsRefusal(refusal: SetLimitsRefusal): string {
  return match(refusal)
    .with(
      { kind: 'over-max' },
      (over) => `The default ${over.limit} limit would pass its most of ${String(over.max)}.`,
    )
    .with({ kind: 'stale' }, () => 'The task limits changed since they were read. Read them again.')
    .exhaustive();
}

function describeMeters(
  label: string,
  meters: MeterChange | undefined,
): { readonly label: string; readonly value: string }[] {
  return [
    ...(meters?.turns === undefined
      ? []
      : [
          {
            label: `${label} turns`,
            value: meters.turns === null ? 'no limit' : String(meters.turns),
          },
        ]),
    ...(meters?.dollars === undefined
      ? []
      : [
          {
            label: `${label} dollars`,
            value: meters.dollars === null ? 'no limit' : String(meters.dollars),
          },
        ]),
  ];
}
