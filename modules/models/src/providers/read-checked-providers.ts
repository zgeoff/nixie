import type { ReadTx } from '@heynixie/kernel';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import type { CheckedProvider } from './pick-provider-issues.ts';
import { readConnection } from './read-connection.ts';

// Every provider that takes a credential, as the store holds it.
export async function readCheckedProviders<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: Pick<ModelsDeps<Profile>, 'credentials' | 'providers'>,
): Promise<readonly CheckedProvider[]> {
  const checked: CheckedProvider[] = [];

  for (const provider of deps.providers) {
    if (provider.connect.kind === 'none') {
      continue;
    }

    const connection = await readConnection(tx, provider, deps.credentials);

    checked.push({
      id: provider.id,
      name: provider.name,
      isConnected: connection.state !== 'not-connected',
      isEnded: connection.state === 'ended',
      isRefused: (connection.row?.refused_at_ms ?? null) !== null,
    });
  }

  return checked;
}
