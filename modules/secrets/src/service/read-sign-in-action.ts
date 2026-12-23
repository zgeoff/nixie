import type { ActionID, ReadTx } from '@heynixie/kernel';
import type { SecretRef, SecretsScope } from '../stored/types.ts';
import type { ServiceTables } from './sites-projection.ts';

type ServiceScope = SecretsScope<'secrets', 'secret', ServiceTables>;

// The action that last signed in, or null for a sign-in that no action made.
export async function readSignInAction(
  tx: ReadTx<ServiceScope>,
  ref: SecretRef,
): Promise<ActionID | null> {
  const row = await tx.db
    .selectFrom('secrets_sign_ins')
    .select('action_id')
    .where('ref', '=', ref)
    .executeTakeFirst();

  return row?.action_id ?? null;
}
