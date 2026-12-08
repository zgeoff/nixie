import type { Kysely } from 'kysely';
import type { CallsTables } from '../types';

// Whether do not disturb is on. It is off until the user first sets it.
export async function readDoNotDisturb(db: Kysely<unknown>): Promise<boolean> {
  const row = await db
    .$extendTables<CallsTables>()
    .selectFrom('call_do_not_disturb')
    .select('is_on')
    .executeTakeFirst();

  return row?.is_on === 1;
}
