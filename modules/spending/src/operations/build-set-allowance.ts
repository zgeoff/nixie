import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_SPENDING, MICROS_IN_DOLLAR } from '../constants.ts';
import { toDollars } from '../money/to-dollars.ts';
import { toMicrosUp } from '../money/to-micros-up.ts';
import { readLimits } from '../settings/read-limits.ts';
import { spendingSettings } from '../settings/spending-settings.ts';
import type { PaidTool, SpendingScope } from '../types.ts';
import { NO_TOOL, PERIOD_FIELD, TOOL_FIELD, buildNoTool, describeNoTool } from './tool-field.ts';
import type { NoTool } from './tool-field.ts';

const setAllowanceInput = z.strictObject({
  tool: TOOL_FIELD,
  period: PERIOD_FIELD,
  dollars: z
    .number()
    .positive()
    .max(Number.MAX_SAFE_INTEGER / MICROS_IN_DOLLAR)
    .nullable()
    .describe(
      'What the tool may cost in the period. null goes back to the amount that the app starts the tool with.',
    ),
});

type SetAllowanceInput = z.infer<typeof setAllowanceInput>;

// Changes what a paid tool may cost. It holds from the next call, and takes nothing back. It also lets
// every paid tool go on when nixie can't read what the user set.
export function buildSetAllowance(
  tools: readonly PaidTool[],
): Operation<SpendingScope, SetAllowanceInput, null, NoTool> {
  const find = (name: string) => tools.find((candidate) => candidate.tool === name);

  return {
    description: 'Sets what a paid tool may cost in a day, a week or a month.',
    input: setAllowanceInput,
    output: z.null(),
    refusal: NO_TOOL,
    describeRefusal: describeNoTool,
    impact: () => CHANGES_SPENDING,

    // The assistant can read what the user did, and never reads a figure of spending.
    describe: (input) => ({
      sentence: `Change what ${find(input.tool)?.label ?? input.tool} may cost in a ${input.period}`,
      fields: [
        {
          label: 'Dollars',
          value:
            input.dollars === null
              ? 'The amount that the app starts with'
              : String(toDollars(toMicrosUp(input.dollars))),
          isPrivate: true,
        },
      ],
    }),
    apply: async (tx, input) => {
      if (find(input.tool) === undefined) {
        return refuse(buildNoTool(tools, input.tool));
      }

      const limits = await readLimits(tx);

      const { [input.period]: _before, ...others } = limits.set[input.tool] ?? {};

      const kept =
        input.dollars === null ? others : { ...others, [input.period]: toMicrosUp(input.dollars) };

      await spendingSettings.change(tx, {
        allowances: { ...limits.set, [input.tool]: kept },

        // Off again once nixie reads every change, so the next one that it misses stops the tools.
        isSetAgain: !limits.isWhole,
      });

      return done(null);
    },
  };
}
