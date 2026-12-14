import type { Kysely } from 'kysely';
import type { APIContext, APITables } from '../types';

export async function readClientLock(
  db: Kysely<unknown>,
  identityID: string,
  clock: Pick<APIContext['clock'], 'now'>,
) {
  const row = await db
    .$extendTables<APITables>()
    .selectFrom('client_locks')
    .selectAll()
    .where('identity_id', '=', identityID)
    .executeTakeFirst();

  const serverNowMs = clock.now();
  const idleUntilMs = row?.idle_until_ms ?? null;
  const expired = idleUntilMs !== null && idleUntilMs <= serverNowMs;

  return {
    sessionID: identityID,
    generation: (row?.generation ?? 0) + (expired ? 1 : 0),
    locked: row?.is_manual === 1 || expired,
    idleMs: row?.idle_ms ?? null,
    idleUntilMs,
    serverNowMs,
  };
}
