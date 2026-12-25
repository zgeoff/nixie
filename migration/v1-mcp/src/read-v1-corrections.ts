import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';

const keySchema = z.strictObject({ idempotencyKey: z.string() });
const checkSchema = z.strictObject({ check: z.string() });

const correctionSchema = z.object({
  effects: z.array(z.string()),
  destinations: z.array(z.string()),
  amount: z.string().nullable(),

  // null for each argument that can hold text
  content: z.array(z.string()).nullable(),
  reconcile: z.union([keySchema, checkSchema]).nullable(),
});

const correctionsSchema = z.record(z.string(), z.record(z.string(), correctionSchema));
const formSchema = z.object({ mcp: correctionsSchema.nullish() });
const rowSchema = z.object({ form: z.string() });

// Your corrections of tools, by v1's ID of the server and then by the tool's own name.
export type V1Corrections = z.output<typeof correctionsSchema>;

// Reads the corrections that v1 worked by last. A source with no definitions tables never held any.
// Throws when they break v1's schema, which only a damaged source can hold.
export function readV1Corrections(source: V1Source): V1Corrections {
  const tables = source.all(
    "select name from sqlite_master where type = 'table' and name in ('definition_seeds', 'definition_snapshots')",
  );

  if (tables.length < 2) {
    return {};
  }

  const [row] = source.all(
    `select snapshot.form from definition_seeds as seed
      join definition_snapshots as snapshot on snapshot.snapshot_hash = seed.snapshot_hash
      order by seed.seed desc limit 1`,
  );

  return row === undefined
    ? {}
    : (formSchema.parse(JSON.parse(rowSchema.parse(row).form)).mcp ?? {});
}
