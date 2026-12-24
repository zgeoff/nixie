import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_SPENDING, MOST_DOLLARS } from '../constants.ts';
import { toDollars } from '../money/to-dollars.ts';
import { toMicrosUp } from '../money/to-micros-up.ts';
import { toZonedDate } from '../period/to-zoned-date.ts';
import { CHARGES_PROJECTION } from '../projections/charges-projection.ts';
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
    .min(0)
    .max(MOST_DOLLARS)
    .nullable()
    .describe('What the tool may cost in the period. 0 turns it off, and null is no limit.'),
});

type SetAllowanceInput = z.infer<typeof setAllowanceInput>;

// The zone whose date is the latest anywhere, so no charge made by now has a later one.
const LATEST_ZONE = 'Pacific/Kiritimati';

// Changes what a paid tool may cost. It holds from the next call, and takes nothing back. It also lets
// every paid tool go on when nixie can't read what the user set, or a charge, not even at a start.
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
          value: input.dollars === null ? 'No limit' : String(toDollars(toMicrosUp(input.dollars))),
          isPrivate: true,
        },
      ],
    }),
    apply: async (tx, input) => {
      if (find(input.tool) === undefined) {
        return refuse(buildNoTool(tools, input.tool));
      }

      // Rounded up as a charge is, so no amount but 0 turns the tool off.
      const micros = input.dollars === null ? null : toMicrosUp(input.dollars);

      const limits = await readLimits(tx);
      const hasCharges = await tx.readIsWhole([CHARGES_PROJECTION.name]);

      const isFirstAfterLoss = !hasCharges && limits.lostThrough === null;

      await spendingSettings.change(tx, {
        allowances: {
          ...limits.set,
          [input.tool]: { ...limits.set[input.tool], [input.period]: micros },
        },
        ...(limits.isKnown ? {} : { isSetAgain: true }),
        ...(isFirstAfterLoss ? { lostThrough: toZonedDate(tx.nowMs, LATEST_ZONE) } : {}),
      });

      return done(null);
    },
  };
}
