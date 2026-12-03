import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { DefinitionsTables } from '../types';

const formSchema = z.looseObject({ destinations: z.string().array().optional() });

// The destination patterns that a stored version of a job's definition gives standing permission.
// A version that is not stored gives none.
export async function readDefinitionDestinations(
  db: Kysely<unknown>,
  definitionHash: string,
): Promise<readonly string[]> {
  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('task_definition_versions')
    .select('form')
    .where('definition_hash', '=', definitionHash)
    .executeTakeFirst();

  if (row === undefined) {
    return [];
  }

  return formSchema.parse(JSON.parse(row.form)).destinations ?? [];
}
