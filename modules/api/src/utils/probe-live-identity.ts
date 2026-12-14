import type { Kysely } from 'kysely';
import type { APIContext, APITables } from '../types';
import { readClientLock } from './read-client-lock';

// The caller runs this inside the action's write transaction, so a revoke that commits after the
// call resolved its session still stops the action. Outside a transaction it answers for now only.
export async function probeLiveIdentity(
  db: Kysely<unknown>,
  context: APIContext,
  identityID: string,
): Promise<boolean> {
  const row = await db
    .$extendTables<APITables>()
    .selectFrom('identities')
    .select('identity_id')
    .where('identity_id', '=', identityID)
    .where('revoked_at', 'is', null)
    .where('last_seen_at', '>=', context.clock.now() - context.settings.sessionIdleMs)
    .executeTakeFirst();

  if (!row) {
    return false;
  }

  const state = await readClientLock(db, identityID, context.clock);

  return !state.locked;
}
