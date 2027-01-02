import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';
import { buildAccountEffects } from '../accounts/build-account-effects.ts';
import type { createAccounts } from '../accounts/create-accounts.ts';
import { listUses } from '../accounts/list-uses.ts';
import { readAccountImpact } from '../accounts/read-account-impact.ts';
import { readAccount } from '../accounts/read-account.ts';
import { CHANGES_MODELS, SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import { readSignIn } from '../sign-in/read-sign-in.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';

const input = z.strictObject({
  connectionID: z.string().min(1).describe('The account ID from models_read.'),
});

export function buildDisconnect(
  deps: ModelsDeps<unknown>,
  accounts: ReturnType<typeof createAccounts>,
): Operation<ModelsScope, z.infer<typeof input>, boolean> {
  const effects = buildAccountEffects(deps.products, 'models.disconnect');

  return {
    effects: effects.declared,
    description:
      'Permanently disconnects one model account and ends every use of it. Choose another account for the affected models. Use models_revoke to stop just one use.',
    input,
    output: z.boolean(),
    impact: async (given, tx) => {
      const row = await readAccount(tx, given.connectionID);
      const permissions = await listUses(tx, given.connectionID);

      return {
        ...CHANGES_MODELS,
        effects: effects.pick(row?.provider ?? null, permissions),
        uses: [{ type: 'models.connection', id: given.connectionID }],
      };
    },
    describe: async (given, tx) => {
      const impact = await readAccountImpact(tx, deps, given.connectionID);

      return {
        sentence: `Disconnect ${impact.name} permanently`,
        fields: [
          ...impact.fields,
          {
            label: 'Waiting requests',
            value:
              'Requests on this account will stop. Choose another account for each affected use.',
          },
        ],
        basis: impact.basis,
      };
    },
    apply: async (tx, given) => {
      const connectionID = given.connectionID;

      const row = await readAccount(tx, connectionID);

      if (row === undefined) {
        return done(false);
      }

      for (const purpose of await listUses(tx, connectionID)) {
        await accounts.revoke(tx, { connectionID, purpose }, tx.action.actor);
      }

      const signIn = await readSignIn(tx, connectionID);

      if (signIn !== null) {
        await tx.dropWords({ type: SIGN_IN_SUBJECT_TYPE, id: signIn.subjectID });
      }

      if (row.ref !== null) {
        const credential = deps.credentials[row.provider];

        if (credential === undefined) {
          return done(false);
        }

        await credential.remove(tx, row.ref);
      }

      const subject = { type: 'models.connection', id: connectionID } as const;

      await tx.stopCause(subject);
      await tx.withdrawQuestions(subject);

      await tx.append({
        kind: ACCOUNT_KINDS.retired,
        subject,
        clear: {},
      });

      return done(true);
    },
  };
}
