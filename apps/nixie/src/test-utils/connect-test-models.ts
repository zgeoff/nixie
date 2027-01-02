import { TEXT_USES } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { NixieHost } from '../start/open-nixie-host.ts';
import type { TestModels } from './types.ts';

// Connects an account at each provider with a made-up key, allows it every use, and has the
// conversation run on the first choice. A store that has an account keeps what it has, so a test can
// call this after each start.
export async function connectTestModels(
  you: Pick<NixieHost['you'], 'act'>,
  models: TestModels,
): Promise<void> {
  const read = await you.act('models.read', {});

  invariant(read.kind === 'done', () => `the models read ended ${JSON.stringify(read)}`);

  if (read.value.connections.length > 0) {
    return;
  }

  for (const provider of models.providers) {
    const connected = await you.act('models.connect', {
      provider: provider.id,
      key: `${provider.id}-test-key`,
      label: provider.name,
    });

    invariant(connected.kind === 'done', () => `the account ended ${JSON.stringify(connected)}`);

    const connectionID = connected.value.connectionID;

    for (const use of TEXT_USES) {
      const allowed = await you.act('models.allow', { connectionID, purpose: use.id });

      invariant(allowed.kind === 'done', () => `the use ended ${JSON.stringify(allowed)}`);
    }

    if (provider.id === models.first.choice.provider) {
      const chosen = await you.act('models.choose', {
        conversation: { ...models.first.choice, connectionID },
      });

      invariant(chosen.kind === 'done', () => `the choice ended ${JSON.stringify(chosen)}`);
    }
  }
}
