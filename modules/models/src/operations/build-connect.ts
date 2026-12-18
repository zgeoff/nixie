import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import { readConnection } from '../providers/read-connection.ts';
import type { Keyrings } from '../providers/read-connection.ts';
import { writeAsked } from '../sign-in/write-asked.ts';
import type { ModelsScope, Provider } from '../types.ts';

const connectInput = z.strictObject({
  provider: z.string(),
  key: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('The key or token to paste, for a provider that takes one.'),
});

const connectRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-provider'), provider: z.string() }),
  z.object({ kind: z.literal('needs-key'), name: z.string(), asks: z.string() }),
  z.object({ kind: z.literal('takes-no-key'), name: z.string() }),
]);

type ConnectRefusal = z.infer<typeof connectRefusal>;

// Connects a provider, also one that is connected already. A pasted key is kept at once. A provider that
// signs in with a code is only noted here: the worker talks to it, and models.read shows the code.
export function buildConnect<Profile>(
  providers: readonly Provider<Profile>[],
  keyrings: Keyrings,
): Operation<ModelsScope, z.infer<typeof connectInput>, null, ConnectRefusal> {
  const find = (id: string) => providers.find((provider) => provider.id === id);

  return {
    description:
      'Connects a model provider, with a pasted key or by starting a sign-in. models.read then shows how it stands.',
    input: connectInput,
    output: z.null(),
    refusal: connectRefusal,
    describeRefusal: describeConnectRefusal,

    // Each model request then sends what it holds to one more place.
    impact: () => ({ ...CHANGES_MODELS, widensAccess: true }),
    secret: { input: ['key'] },
    describe: (input) => ({
      sentence: `Connect ${find(input.provider)?.name ?? input.provider}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const provider = find(input.provider);

      if (provider === undefined) {
        return refuse({ kind: 'no-provider', provider: input.provider } as const);
      }

      const connect = provider.connect;
      const keyring = keyrings[provider.id];

      if (connect.kind === 'none' || keyring === undefined) {
        return refuse({ kind: 'takes-no-key', name: provider.name } as const);
      }

      if (connect.kind === 'code') {
        if (input.key !== undefined) {
          return refuse({ kind: 'takes-no-key', name: provider.name } as const);
        }

        await writeAsked(tx, provider.id);

        return done(null);
      }

      if (input.key === undefined) {
        return refuse({ kind: 'needs-key', name: provider.name, asks: connect.asks } as const);
      }

      const connection = await readConnection(tx, keyring);

      const kept =
        connection.ref === null
          ? { value: input.key, label: 'a key you pasted' }
          : { ref: connection.ref, value: input.key };

      await keyring.put(tx, kept);

      return done(null);
    },
  };
}

function describeConnectRefusal(refusal: ConnectRefusal): string {
  return match(refusal)
    .with({ kind: 'no-provider' }, (refused) => `This nixie has no provider ${refused.provider}.`)
    .with({ kind: 'needs-key' }, (refused) => `${refused.name} needs a key: ${refused.asks}`)
    .with({ kind: 'takes-no-key' }, (refused) => `${refused.name} takes no key.`)
    .exhaustive();
}
