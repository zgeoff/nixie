import { withTriggersDropped } from '@heynixie/db/database';
import type { Log } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { sql } from 'kysely';
import { z } from 'zod';

const seedPayloadSchema = z.looseObject({
  effects: z.record(z.string(), z.unknown()),
  repoBudgets: z.array(z.looseObject({})),
});

const rowSchema = z.object({ payload: z.string() });

export interface LegacyToolNamesSeedRecord {
  readonly sequence: number;

  // the override and the budget, each as the release before held it
  readonly effects: Readonly<Record<string, string>>;
  readonly budget: { readonly id: string; readonly counts: string };
}

// A seed record of the release before a rename: the effects override of each tool under its old
// name, and the repo budgets under one old name. It moves what the seed wrote to those names.
export async function seedLegacyToolNamesSeedRecord(
  log: Log,
  input: LegacyToolNamesSeedRecord,
): Promise<void> {
  await withWriteTransaction(log.writer, (tx) =>
    withTriggersDropped(tx, async () => {
      const found = await sql`select payload from records
        where sequence = ${input.sequence}`.execute(tx);

      const stored = seedPayloadSchema.parse(JSON.parse(rowSchema.parse(found.rows[0]).payload));

      const effects = Object.fromEntries(
        Object.entries(stored.effects).map(([tool, override]) => [
          input.effects[tool] ?? tool,
          override,
        ]),
      );

      const repoBudgets = stored.repoBudgets.map((budget) => ({ ...budget, ...input.budget }));

      await sql`update records set payload = ${JSON.stringify({ ...stored, effects, repoBudgets })}
        where sequence = ${input.sequence}`.execute(tx);
    }),
  );
}
