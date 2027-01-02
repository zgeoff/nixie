import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { buildAccountEffects } from '../accounts/build-account-effects.ts';
import type { createAccounts } from '../accounts/create-accounts.ts';
import { CHANGES_MODELS } from '../constants.ts';
import type { ModelsScope } from '../types.ts';

const input = z.strictObject({
  connectionID: z.string().min(1).describe('The account ID from models_read.'),
  purpose: z.string().min(1).describe('A use listed for this account in models_read.'),
});

const refusal = z.object({ kind: z.enum(['missing', 'unsupported']) });

export function buildPermission(
  accounts: ReturnType<typeof createAccounts>,
  allow: boolean,
): Operation<ModelsScope, z.infer<typeof input>, null, z.infer<typeof refusal>> {
  const operation = allow ? 'models.allow' : 'models.revoke';
  const effects = buildAccountEffects(accounts.products, operation);

  return {
    effects: effects.declared,
    description: allow
      ? 'Allows one use of a connected account. Use it only when models_read lists models.allow for the purpose. Choose the model separately.'
      : 'Stops one use of an account, including requests in progress. Use it to restrict one permission and keep the others working. To remove the account permanently, use models_disconnect.',
    input,
    output: z.null(),
    refusal,
    describeRefusal: (problem) =>
      problem.kind === 'missing'
        ? 'Finish connecting this account.'
        : 'Choose a supported use and its approval operation from models_read.',
    impact: async (given, tx) => {
      const read = await accounts.describe(tx, given);

      return {
        ...CHANGES_MODELS,
        widensAccess: allow,
        effects: effects.pick(read.providerID, [given.purpose]),
        uses: [{ type: 'models.connection', id: given.connectionID }],
        contacts:
          !allow || read.origin === null
            ? []
            : [
                read.within === undefined
                  ? read.origin
                  : { origin: read.origin, within: read.within },
              ],
      };
    },
    describe: async (given, tx) => {
      const read = await accounts.describe(tx, given);

      return {
        sentence: `${allow ? 'Allow' : 'Stop'} ${given.purpose} for ${read.label} (${read.provider})`,
        fields: [
          { label: 'Use', value: read.disclosure },
          { label: 'Destination', value: read.origin ?? 'Unavailable' },
        ],
        basis: read.basis,
      };
    },
    apply: async (tx, given) => {
      if (!allow) {
        const current = await accounts.describe(tx, given);

        if (current.providerID === null) {
          return refuse({ kind: 'missing' } as const);
        }

        if (!current.isAvailable) {
          return refuse({ kind: 'unsupported' } as const);
        }

        await accounts.revoke(tx, given, tx.action.actor);

        return done(null);
      }

      const error = await accounts.allow(tx, given, tx.action, 'models.allow');

      return error === null ? done(null) : refuse({ kind: error });
    },
  };
}
