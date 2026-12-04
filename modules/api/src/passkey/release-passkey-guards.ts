import type { Transaction } from 'kysely';
import type { APIContext, APITables } from '../types';

// Lets each guard release what it holds for the passkey, in the transaction of the revoke. The
// result runs what the guards left for after the commit.
export async function releasePasskeyGuards(
  context: Pick<APIContext, 'readRevokeGuards'>,
  tx: Transaction<unknown>,
  passkeyID: string,
): Promise<() => Promise<void>> {
  const guards = context.readRevokeGuards?.() ?? [];

  const row = await tx
    .$extendTables<APITables>()
    .selectFrom('passkeys')
    .select('credential_id')
    .where('passkey_id', '=', passkeyID)
    .executeTakeFirst();

  if (row === undefined || guards.length === 0) {
    return () => Promise.resolve();
  }

  const settles: (() => Promise<void>)[] = [];

  for (const guard of guards) {
    const settle = await guard.release(tx, row.credential_id);

    settles.push(settle);
  }

  return async () => {
    for (const settle of settles) {
      await settle();
    }
  };
}
