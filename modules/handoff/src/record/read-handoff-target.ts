import type { LogTables } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { handoffCommittedCodec } from './handoff-committed-codec';

// The folder name a committed handoff published its copy under, or null when the folder holds no
// committed handoff.
export async function readHandoffTarget(db: Kysely<unknown>): Promise<string | null> {
  const row = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('payload')
    .where('kind', '=', handoffCommittedCodec.kind)
    .executeTakeFirst();

  return row === undefined
    ? null
    : handoffCommittedCodec.decode(parseJSONObject(row.payload)).target;
}
