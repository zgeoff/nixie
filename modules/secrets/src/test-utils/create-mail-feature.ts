import { defineFeature, done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { parseSecretRef, secretsFor } from '../stored/secrets-for.ts';
import type { SecretsScope, SecretsTables, SlotAccess } from '../stored/types.ts';
import type { SecretScrub } from '../types.ts';
import type { SecretUses } from '../use/create-secret-door.ts';
import type { SecretUse } from '../use/types.ts';

type MailTables = SecretsTables<'mail', 'grant'>;

export interface MailOptions {
  readonly uses: SecretUses;
  readonly scrub: SecretScrub;

  // the store access a service would have of its own
  readonly access: () => SlotAccess<SecretsScope<'mail', 'grant', MailTables>>;

  // the accounts that the sweep disconnects with no user and no thread behind it
  readonly abandoned: string[];

  // what each act of the sweep came to
  readonly swept: string[];
}

const OUTSIDE = [{ kind: 'host', id: 'mail.test' }];

// A mail account over a renewing OAuth grant. It never sees a token.
export function createMailFeature(options: MailOptions) {
  const grants = secretsFor<MailTables>()({ owner: 'mail', type: 'grant', scrub: options.scrub });

  const kit = defineFeature<MailTables>()({
    name: 'mail',
    subjects: { grant: { shortIDPrefix: 'g' } },
    migrations: grants.migrations,
  });

  const toUse = (account: string): SecretUse => {
    const ref = parseSecretRef(account);

    return {
      ref,
      source: grants.source(ref, (work) => options.access().read(work)),
      binding: {
        origins: ['https://mail.test'],
        methods: ['GET', 'POST'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
      grant: {
        slot: grants.slot(ref, {
          read: (work) => options.access().read(work),
          write: (work) => options.access().write(work),
        }),
        tokenURL: 'https://accounts.test/token',
        revokeURL: 'https://accounts.test/revoke',
        origins: ['https://accounts.test'],
        clientID: 'nixie-garden',
        clientSecret: {
          read: () => Promise.resolve({ kind: 'present', value: 'client-secret-marrow' }),
        },
      },
    };
  };

  const read = kit.operation({
    description: 'Reads the inbox of an account.',
    input: z.object({ account: z.string() }),
    output: z.object({ text: z.string() }),
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: OUTSIDE,
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Read the inbox.', fields: [] }),
    apply: (tx, input) => tx.send({ account: input.account }),
    send: {
      intent: z.object({ account: z.string() }),
      retry: { kind: 'repeatable' },
      waitMs: 30_000,
      attempt: async (intent, context) => {
        const reply = await options.uses.fetch(toUse(intent.account), 'https://mail.test/inbox', {
          signal: context.signal,
        });

        return reply.text();
      },
      record: (_tx, _intent, outcome) => {
        const text = outcome.kind === 'done' ? outcome.sent : null;
        const answer = text === null ? undefined : done({ text });

        return Promise.resolve(answer);
      },
    },
  });

  const disconnect = kit.operation({
    description: 'Disconnects an account and tells its provider.',
    input: z.object({ account: z.string() }),
    output: z.object({ provider: z.enum(['ended', 'refused', 'unknown']) }),
    refusal: z.object({ kind: z.literal('no-such-account') }),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'host', id: 'accounts.test' }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Disconnect the account.', fields: [] }),
    apply: async (tx, input) => {
      const withdrawn = await options.uses.withdraw(
        tx,
        parseSecretRef(input.account),
        grants.withdraw,
      );

      if (withdrawn.kind !== 'applied') {
        return refuse({ kind: 'no-such-account' as const });
      }

      return tx.send({ account: input.account });
    },
    send: {
      intent: z.object({ account: z.string() }),
      retry: { kind: 'never' },
      waitMs: 30_000,
      attempt: (intent, context) =>
        options.uses.revoke(
          toUse(intent.account),
          grants.lastSource(parseSecretRef(intent.account), context.read),
          context.signal,
        ),

      // A cut attempt settles as unknown with no question, so the erase below never waits on it.
      probe: () => Promise.resolve({ kind: 'landed', sent: 'unknown' }),
      record: async (tx, intent, outcome) => {
        await grants.erase(tx, parseSecretRef(intent.account));

        return outcome.kind === 'done' ? done({ provider: outcome.sent ?? 'unknown' }) : undefined;
      },
    },
  });

  const sweep = kit.worker({
    name: 'sweep',
    everyMs: 60_000,
    work: async (context) => {
      for (const account of options.abandoned.splice(0)) {
        const result = await context.act('mail.disconnect', { account });

        options.swept.push(result.kind);
      }
    },
  });

  return {
    grants,
    feature: kit.feature({
      operations: { 'mail.read': read, 'mail.disconnect': disconnect },
      projections: [kit.projection(grants.projection)],
      workers: [sweep],
    }),
  };
}
