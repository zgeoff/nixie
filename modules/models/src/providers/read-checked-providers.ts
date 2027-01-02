import type { ReadTx } from '@heynixie/kernel';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import type { CheckedProvider } from './pick-provider-issues.ts';
import { readConnection } from './read-connection.ts';
import type { PlanStanding } from './render-plans-line.ts';

// Keep names the user typed off the lock screen. The issue key distinguishes two accounts.
export async function readCheckedProviders<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
) {
  const providers: CheckedProvider[] = [];
  const plans: PlanStanding[] = [];

  const accounts = await tx.db
    .selectFrom('models_connections')
    .select(['provider', 'connection_id', 'refused_at_ms'])
    .where('retired', '=', 0)
    .where('ref', 'is not', null)
    .orderBy('created_seq')
    .execute();

  for (const account of accounts) {
    const product = deps.products.find((item) => item.id === account.provider);

    if (product === undefined) {
      continue;
    }

    const connection = await readConnection(tx, account.connection_id, deps.credentials);

    providers.push({
      id: account.connection_id,
      name: product.name,
      isConnected: connection.state !== 'not-connected',
      isEnded: connection.state === 'ended',
      isRefused: account.refused_at_ms !== null,
    });

    if (deps.providers.some((item) => item.id === account.provider && item.isPlan === true)) {
      plans.push({ name: product.name, state: connection.state });
    }
  }

  return { providers, plans };
}
