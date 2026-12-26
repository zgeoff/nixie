import type { ActionID, WriteTx } from '@heynixie/kernel';
import type { SecretRef, SecretsScope } from '../stored/types.ts';
import { SITES_KINDS } from './sites-projection.ts';
import type { ServiceTables } from './sites-projection.ts';

type ServiceScope = SecretsScope<'secrets', 'secret', ServiceTables>;

// Keeps which action signed in, for the rules to find what the user did or approved, or null when no
// action did.
export async function writeSignInAction(
  tx: WriteTx<ServiceScope>,
  ref: SecretRef,
  actionID: ActionID | null,
): Promise<void> {
  await tx.append({
    kind: SITES_KINDS.signedIn,
    subject: tx.newSubject('secrets.secret'),
    clear: { ref, actionID },
  });
}
