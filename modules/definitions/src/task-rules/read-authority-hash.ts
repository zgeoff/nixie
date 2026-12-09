import { parseJSONObject } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { DefinitionsTables } from '../types';
import { buildAuthorityHash } from './build-authority-hash';

const filesSchema = z.record(z.string(), z.string());

// The authority hash of a stored version, or null when the version is not stored.
export async function readAuthorityHash(
  db: Kysely<unknown>,
  definitionHash: string,
): Promise<string | null> {
  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('task_definition_versions')
    .select(['definition_id', 'form', 'files'])
    .where('definition_hash', '=', definitionHash)
    .executeTakeFirst();

  return row === undefined
    ? null
    : buildAuthorityHash({
        definitionID: row.definition_id,
        form: parseJSONObject(row.form),
        files: filesSchema.parse(JSON.parse(row.files)),
      });
}
