import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { buildAccountEffects } from '../accounts/build-account-effects.ts';
import { listUses } from '../accounts/list-uses.ts';
import { readAccountImpact } from '../accounts/read-account-impact.ts';
import { readAccount } from '../accounts/read-account.ts';
import { CHANGES_MODELS } from '../constants.ts';
import { writeConnected } from '../providers/write-connected.ts';
import { writeAsked } from '../sign-in/write-asked.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { checkLastDay } from './check-last-day.ts';
import { keyInput } from './key-input.ts';

const input = z.strictObject({
  connectionID: z.string().min(1).describe('The account ID from models_read.'),
  expectedRevision: z
    .int()
    .nonnegative()
    .describe('The current revision of that account from models_read.'),
  sameAccount: z
    .literal(true)
    .describe(
      'Confirm the new key belongs to this same account. Connect a different account separately.',
    ),
  ...keyInput,
});

const refusal = z.object({ kind: z.enum(['changed', 'missing', 'credential']) });

export function buildReplace(
  deps: ModelsDeps<unknown>,
): Operation<ModelsScope, z.infer<typeof input>, null, z.infer<typeof refusal>> {
  const effects = buildAccountEffects(deps.products, 'models.replace');

  return {
    effects: effects.declared,
    description:
      'Replaces a key or restarts sign-in for the same model account. Use it to rotate credentials for all permitted uses and waiting requests on that account. For a different account use models_connect. The old credential stays until the replacement succeeds.',
    input,
    output: z.null(),
    refusal,
    describeRefusal: (problem) =>
      problem.kind === 'credential'
        ? 'Check the sign-in method. Paste a key only for an API account.'
        : 'Read the account again. Connect a new account if it was disconnected.',
    secret: { input: ['key'] },
    check: checkLastDay,
    impact: async (given, tx) => {
      const row = await readAccount(tx, given.connectionID);

      const product = deps.products.find((item) => item.id === row?.provider);

      const permissions = await listUses(tx, given.connectionID);

      return {
        ...CHANGES_MODELS,
        widensAccess: true,
        effects: effects.pick(row?.provider ?? null, permissions),
        uses: [{ type: 'models.connection', id: given.connectionID }],
        contacts:
          product?.connect.kind === 'code'
            ? [product.connect.signInOrigin, ...new Set(product.purposes.map((use) => use.origin))]
            : [],
      };
    },
    describe: async (given, tx) => {
      const impact = await readAccountImpact(tx, deps, given.connectionID);

      return {
        sentence: `Replace the credential for ${impact.name}`,
        fields: [
          ...impact.fields,
          {
            label: 'Waiting requests',
            value:
              'Approved requests waiting to run will use the new credential. Pending approvals for this account will close.',
          },
          { label: 'Last day', value: given.lastDay ?? 'Not set' },
        ],
        basis: impact.basis,
      };
    },
    apply: async (tx, given) => {
      const row = await readAccount(tx, given.connectionID);

      if (row === undefined) {
        return refuse({ kind: 'missing' } as const);
      }

      if (row.revision !== given.expectedRevision) {
        return refuse({ kind: 'changed' } as const);
      }

      const product = deps.products.find((item) => item.id === row.provider);
      const credential = deps.credentials[row.provider];

      if (product?.connect.kind === 'code' && given.key === undefined) {
        await writeAsked(tx, given.connectionID, tx.action.id, row.revision);
      } else if (
        product?.connect.kind === 'paste' &&
        credential !== undefined &&
        given.key !== undefined &&
        row.ref !== null
      ) {
        await writeConnected(tx, {
          connectionID: given.connectionID,
          revision: row.revision,
          credential,
          ref: row.ref,
          key: given.key,
          actionID: tx.action.id,
          lastDay: given.lastDay,
        });
      } else {
        return refuse({ kind: 'credential' } as const);
      }

      return done(null);
    },
  };
}
