import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import { readConnection } from '../providers/read-connection.ts';
import { writeConnected } from '../providers/write-connected.ts';
import { writeAsked } from '../sign-in/write-asked.ts';
import type { ModelsDeps, ModelsScope, Provider } from '../types.ts';

const connectInput = z.strictObject({
  provider: z.string().describe("The provider's ID, as models.read gives it."),
  key: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('The key or token to paste. Leave it out for a provider that signs in with a code.'),
  lastDay: z.iso.date().optional().describe('The last day the key works, such as 2027-09-01.'),
});

const connectRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-provider'), provider: z.string() }),
  z.object({ kind: z.literal('takes-no-key'), name: z.string() }),
  z.object({ kind: z.literal('needs-key'), name: z.string(), asks: z.string() }),
]);

type ConnectRefusal = z.infer<typeof connectRefusal>;

// It reaches nothing itself. A wrong key shows at its first use, and a worker asks the provider for a
// code. The provider's places are in the contacts, so this action stands in for the user's answer
// when a request goes there.
export function buildConnect<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, z.infer<typeof connectInput>, null, ConnectRefusal> {
  const find = (id: string) => deps.providers.find((provider) => provider.id === id);

  return {
    description:
      'Connects a model provider with a pasted key or starts a plan sign-in. The current connection works until the new one takes its place. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.',
    input: connectInput,
    output: z.null(),
    refusal: connectRefusal,
    describeRefusal: describeConnectRefusal,
    impact: (input) => {
      const provider = find(input.provider);

      return {
        ...CHANGES_MODELS,
        widensAccess: true,
        contacts: provider === undefined ? [] : collectContacts(provider),
      };
    },
    secret: { input: ['key'] },
    describe: (input) => ({
      sentence: `Connect ${find(input.provider)?.name ?? input.provider}`,
      fields: input.lastDay === undefined ? [] : [{ label: 'Last day', value: input.lastDay }],
    }),
    apply: async (tx, input) => {
      const provider = find(input.provider);

      if (provider === undefined) {
        return refuse({ kind: 'no-provider', provider: input.provider } as const);
      }

      const credential = deps.credentials[provider.id];
      const connect = provider.connect;

      if (connect.kind === 'code' && input.key === undefined) {
        await writeAsked(tx, provider.id, tx.action.id);

        return done(null);
      }

      if (connect.kind !== 'paste' || credential === undefined) {
        return refuse({ kind: 'takes-no-key', name: provider.name } as const);
      }

      if (input.key === undefined) {
        return refuse({ kind: 'needs-key', name: provider.name, asks: connect.asks } as const);
      }

      const connection = await readConnection(tx, provider, deps.credentials);

      await writeConnected(tx, {
        provider: provider.id,
        credential,
        ref: connection.ref,
        key: input.key,
        label: 'a key you pasted',
        actionID: tx.action.id,
        lastDay: input.lastDay,
      });

      return done(null);
    },
  };
}

function describeConnectRefusal(refusal: ConnectRefusal): string {
  return match(refusal)
    .with({ kind: 'no-provider' }, (refused) => `This nixie has no provider ${refused.provider}.`)
    .with({ kind: 'takes-no-key' }, (refused) => `${refused.name} takes no key here.`)
    .with({ kind: 'needs-key' }, (refused) => `${refused.name} needs a key. ${refused.asks}`)
    .exhaustive();
}

function collectContacts<Profile>(provider: Provider<Profile>) {
  const site = toContact(provider.reaches);

  return provider.connect.kind === 'code' ? [site, provider.connect.signInOrigin] : [site];
}

function toContact(reaches: Provider<never>['reaches']) {
  return reaches.within === undefined
    ? reaches.origin
    : { origin: reaches.origin, within: reaches.within };
}
