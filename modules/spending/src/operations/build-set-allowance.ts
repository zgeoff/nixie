import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_SPENDING, MICROS_IN_DOLLAR, MOST_DOLLARS } from '../constants.ts';
import { spendingSettings } from '../settings/spending-settings.ts';
import type { PaidTool, SpendingScope } from '../types.ts';
import { NO_TOOL, PERIOD_FIELD, TOOL_FIELD, buildNoTool, describeNoTool } from './tool-field.ts';
import type { NoTool } from './tool-field.ts';

const setAllowanceInput = z.strictObject({
  tool: TOOL_FIELD,
  period: PERIOD_FIELD,
  dollars: z
    .number()
    .min(0)
    .max(MOST_DOLLARS)
    .nullable()
    .describe('What the tool may cost in the period. 0 turns it off, and null is no limit.'),
});

type SetAllowanceInput = z.infer<typeof setAllowanceInput>;

// Changes what a paid tool may cost. It holds from the next call, and takes nothing back.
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
          value: input.dollars === null ? 'No limit' : String(input.dollars),
          isPrivate: true,
        },
      ],
    }),
    apply: async (tx, input) => {
      if (find(input.tool) === undefined) {
        return refuse(buildNoTool(tools, input.tool));
      }

      // Rounded here once, so what is kept is what the page shows and what a charge is held to.
      const micros = input.dollars === null ? null : Math.round(input.dollars * MICROS_IN_DOLLAR);

      const read = await spendingSettings.read(tx);

      const allowances = read.values.allowances;

      await spendingSettings.change(tx, {
        allowances: {
          ...allowances,
          [input.tool]: { ...allowances[input.tool], [input.period]: micros },
        },
      });

      return done(null);
    },
  };
}
