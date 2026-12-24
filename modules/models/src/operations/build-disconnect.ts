import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_MODELS, PROVIDER_KINDS } from '../constants.ts';
import { writeProviderEvent } from '../providers/write-provider-event.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';

const disconnectInput = z.strictObject({
  provider: z.string().describe("The provider's ID, as models.read gives it."),
});

// Removes a provider's credential. The choices that name the provider stay, so what runs on it
// waits, and goes on once the user connects it again.
export function buildDisconnect<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, z.infer<typeof disconnectInput>, boolean> {
  const findName = (id: string) =>
    deps.providers.find((provider) => provider.id === id)?.name ?? id;

  return {
    description:
      'Disconnects a model provider. What runs on it waits until you connect it again or choose another model.',
    input: disconnectInput,
    output: z.boolean().describe('Whether it was connected.'),
    impact: () => CHANGES_MODELS,
    describe: (input) => ({ sentence: `Disconnect ${findName(input.provider)}`, fields: [] }),
    apply: async (tx, input) => {
      const row = await tx.db
        .selectFrom('models_providers')
        .select('is_connected')
        .where('provider', '=', input.provider)
        .executeTakeFirst();

      if (row?.is_connected !== 1) {
        return done(false);
      }

      const credential = deps.credentials[input.provider];

      const list = await credential?.list(tx);

      for (const kept of list?.kept ?? []) {
        await credential?.remove(tx, kept.ref);
      }

      await writeProviderEvent(tx, {
        kind: PROVIDER_KINDS.disconnected,
        clear: { provider: input.provider },
      });

      return done(true);
    },
  };
}
