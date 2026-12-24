import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_MODELS, PROVIDER_KINDS, SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import { writeProviderEvent } from '../providers/write-provider-event.ts';
import { readSignIn } from '../sign-in/read-sign-in.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';

const disconnectInput = z.strictObject({
  provider: z.string().describe("The provider's ID, as models.read gives it."),
});

// Removes a provider's credential. The choices that name the provider stay, so what runs on it
// waits, and goes on once the user connects it again. A sign-in under way ends with it.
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

      const isConnected = row?.is_connected === 1;

      const signIn = await readSignIn(tx, input.provider);

      if (!isConnected && signIn === null) {
        return done(false);
      }

      if (signIn !== null) {
        await tx.dropWords({ type: SIGN_IN_SUBJECT_TYPE, id: signIn.subjectID });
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

      return done(isConnected);
    },
  };
}
