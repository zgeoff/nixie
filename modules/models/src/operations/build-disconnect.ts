import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import type { Keyrings } from '../providers/read-connection.ts';
import { readPending } from '../sign-in/read-pending.ts';
import { writeClosed } from '../sign-in/write-closed.ts';
import type { ModelsScope, Provider } from '../types.ts';

const disconnectInput = z.strictObject({ provider: z.string() });

// Forgets a provider's credential and cuts what is on its way with it. The choices that name the
// provider stay, so whatever runs on it waits, and goes on once the user connects it again.
export function buildDisconnect<Profile>(
  providers: readonly Provider<Profile>[],
  keyrings: Keyrings,
): Operation<ModelsScope, z.infer<typeof disconnectInput>, boolean> {
  return {
    description:
      'Disconnects a model provider. Whatever runs on it waits until it is connected again or another model is chosen.',
    input: disconnectInput,
    output: z.boolean().describe('Whether it was connected.'),
    impact: () => CHANGES_MODELS,
    describe: (input) => ({
      sentence: `Disconnect ${providers.find((provider) => provider.id === input.provider)?.name ?? input.provider}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const pending = await readPending(tx, input.provider);

      if (pending !== null) {
        await writeClosed(tx, input.provider, pending.subjectID);
      }

      const keyring = keyrings[input.provider];

      if (keyring === undefined) {
        return done(false);
      }

      const list = await keyring.list(tx);

      for (const kept of list.kept) {
        await keyring.remove(tx, kept.ref);
      }

      return done(list.kept.length > 0);
    },
  };
}
