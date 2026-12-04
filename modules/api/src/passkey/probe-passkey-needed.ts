import type { Transaction } from 'kysely';
import type { APIContext, APITables } from '../types';

// Whether a feature's guard says the live passkey must stay, so a revoke refuses. A passkey that is
// revoked already, or unknown, is never needed.
export async function probePasskeyNeeded(
  context: Pick<APIContext, 'readRevokeGuards'>,
  tx: Transaction<unknown>,
  passkeyID: string,
): Promise<boolean> {
  const guards = context.readRevokeGuards?.() ?? [];

  if (guards.length === 0) {
    return false;
  }

  const row = await tx
    .$extendTables<APITables>()
    .selectFrom('passkeys')
    .select('credential_id')
    .where('passkey_id', '=', passkeyID)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();

  if (row === undefined) {
    return false;
  }

  for (const guard of guards) {
    const isNeeded = await guard.probeNeeded(tx, row.credential_id);

    if (isNeeded) {
      return true;
    }
  }

  return false;
}
