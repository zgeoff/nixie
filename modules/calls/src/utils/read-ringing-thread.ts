import type { LogTables } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import type { Call } from '../types';

// The thread that rang the call, or null for a call that nixie did not ring.
export async function readRingingThread(
  db: Kysely<unknown>,
  call: Pick<Call, 'rangSequence'>,
): Promise<string | null> {
  if (call.rangSequence === null) {
    return null;
  }

  const row = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('thread')
    .where('sequence', '=', call.rangSequence)
    .executeTakeFirst();

  return row?.thread ?? null;
}
