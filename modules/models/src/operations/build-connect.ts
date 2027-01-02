import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';
import { buildAccountEffects } from '../accounts/build-account-effects.ts';
import { isInstalled } from '../accounts/is-installed.ts';
import type { AccountDeps } from '../accounts/types.ts';
import { CHANGES_MODELS } from '../constants.ts';
import { writeConnected } from '../providers/write-connected.ts';
import { writeAsked } from '../sign-in/write-asked.ts';
import type { ModelsScope } from '../types.ts';
import { checkLastDay } from './check-last-day.ts';
import { keyInput } from './key-input.ts';

const input = z.strictObject({
  provider: z.string().describe("The provider's ID from models_read."),
  label: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('A name to distinguish this account from others at the same provider.'),
  ...keyInput,
});

const output = z.object({ connectionID: z.string(), pending: z.boolean() });

const refusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-provider'), provider: z.string() }),
  z.object({ kind: z.literal('takes-no-key'), name: z.string() }),
  z.object({ kind: z.literal('needs-key'), name: z.string(), asks: z.string() }),
]);

export function buildConnect(
  deps: AccountDeps,
): Operation<ModelsScope, z.infer<typeof input>, z.infer<typeof output>, z.infer<typeof refusal>> {
  const effects = buildAccountEffects(deps.products, 'models.connect');
  const find = (id: string) => deps.products.find((item) => item.id === id);

  return {
    description:
      'Connects a new model account and returns its connectionID and whether sign-in is pending. Use it to add an account, even at a provider already connected. To rotate a key on the same account, use models_replace. A key pasted in chat stays in the transcript. Allow each use separately with the operation listed in models_read.',
    input,
    effects: effects.declared,
    output,
    refusal,
    secret: { input: ['key'] },
    describeRefusal: (problem) =>
      match(problem)
        .with({ kind: 'no-provider' }, (given) => `This nixie has no provider ${given.provider}.`)
        .with({ kind: 'takes-no-key' }, (given) => `${given.name} takes no key here.`)
        .with({ kind: 'needs-key' }, (given) => `${given.name} needs a key. ${given.asks}`)
        .exhaustive(),
    check: checkLastDay,
    impact: (given) => {
      const product = find(given.provider);

      return {
        ...CHANGES_MODELS,
        widensAccess: true,
        effects: effects.pick(given.provider),
        contacts:
          product?.connect.kind === 'code'
            ? [product.connect.signInOrigin, ...new Set(product.purposes.map((use) => use.origin))]
            : [],
      };
    },
    describe: (given) => ({
      sentence: `Connect ${given.label} to ${find(given.provider)?.name ?? given.provider}`,
      fields: given.lastDay === undefined ? [] : [{ label: 'Last day', value: given.lastDay }],
    }),
    apply: async (tx, given) => {
      const product = find(given.provider);

      if (
        product === undefined ||
        (product.connect.kind !== 'none' &&
          !product.purposes.some((use) => isInstalled(tx.wired, use)))
      ) {
        return refuse({ kind: 'no-provider', provider: given.provider } as const);
      }

      const credential = deps.credentials[product.id];

      if (
        credential === undefined ||
        product.connect.kind === 'none' ||
        (product.connect.kind === 'code' && given.key !== undefined)
      ) {
        return refuse({ kind: 'takes-no-key', name: product.name } as const);
      }

      if (product.connect.kind === 'paste' && given.key === undefined) {
        return refuse({
          kind: 'needs-key',
          name: product.name,
          asks: product.connect.asks,
        } as const);
      }

      const subject = tx.newSubject('models.connection');
      const connectionID = subject.id;

      await tx.append({
        kind: ACCOUNT_KINDS.created,
        subject,
        clear: { provider: product.id },
        payload: { label: given.label },
      });

      if (given.key === undefined) {
        await writeAsked(tx, connectionID, tx.action.id, 0);
      } else {
        await writeConnected(tx, {
          connectionID,
          revision: 0,
          credential,
          ref: null,
          key: given.key,
          actionID: tx.action.id,
          lastDay: given.lastDay,
        });
      }

      return done({ connectionID, pending: given.key === undefined });
    },
  };
}
