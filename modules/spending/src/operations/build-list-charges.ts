import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_SPENDING } from '../constants.ts';
import { toDollars } from '../money/to-dollars.ts';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import { readToday } from '../period/read-today.ts';
import type { SpendingDeps, SpendingScope } from '../types.ts';
import { NO_TOOL, PERIOD_FIELD, TOOL_FIELD, buildNoTool, describeNoTool } from './tool-field.ts';
import type { NoTool } from './tool-field.ts';

const MOST_CHARGES = 200;
const listChargesInput = z.strictObject({ tool: TOOL_FIELD, period: PERIOD_FIELD });

const listedCharge = z.strictObject({
  key: z.string(),

  // null for an unknown price.
  dollars: z.number().nullable(),
  atMs: field.time(),
  isCredited: z.boolean(),
});

const listChargesOutput = z.strictObject({ charges: z.array(listedCharge), isCut: z.boolean() });

// The charges of the period that runs now, oldest first.
export function buildListCharges(
  deps: SpendingDeps,
): Operation<
  SpendingScope,
  z.infer<typeof listChargesInput>,
  z.infer<typeof listChargesOutput>,
  NoTool
> {
  return {
    description: `Lists the newest ${String(MOST_CHARGES)} charges of a paid tool in the day, week or month that runs now, oldest first.`,
    input: listChargesInput,
    output: listChargesOutput,
    refusal: NO_TOOL,
    describeRefusal: describeNoTool,
    impact: () => READS_SPENDING,
    describe: (input) => ({
      sentence: `List what ${input.tool} charged this ${input.period}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      if (deps.tools.every((candidate) => candidate.tool !== input.tool)) {
        return refuse(buildNoTool(deps.tools, input.tool));
      }

      const today = await readToday(tx, deps.readZone);

      const bounds = getPeriodBounds(today, input.period);

      const rows = await tx.db
        .selectFrom('spending_charges')
        .select(['key', 'micros', 'at_ms', 'is_credited'])
        .where('tool', '=', input.tool)
        .where('date', '>=', bounds.from)
        .where('date', '<', bounds.next)
        .orderBy('seq', 'desc')
        .limit(MOST_CHARGES + 1)
        .execute();

      const charges = rows
        .slice(0, MOST_CHARGES)
        .toReversed()
        .map((row) => ({
          key: row.key,
          dollars: row.micros === null ? null : toDollars(row.micros),
          atMs: row.at_ms,
          isCredited: row.is_credited === 1,
        }));

      return done({ charges, isCut: rows.length > MOST_CHARGES });
    },
  };
}
