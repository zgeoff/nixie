import type { LogTables } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { handoffCommittedCodec } from './handoff-committed-codec';

export async function probeHandoffCommitted(db: Kysely<unknown>): Promise<boolean> {
  const row = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('sequence')
    .where('kind', '=', handoffCommittedCodec.kind)
    .executeTakeFirst();

  return row !== undefined;
}
