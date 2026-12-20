import { defineFeature, done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import type { FetchWithSecret } from '../sealed/types.ts';
import { secrets } from '../service/secrets.ts';

export interface MailOptions {
  readonly fetch: FetchWithSecret;

  // the accounts that the sweep disconnects with no user and no thread behind it
  readonly abandoned: string[];

  // what each act of the sweep came to
  readonly swept: string[];
}

const ACCOUNT = z.object({ account: z.string() });
const TEXT = z.object({ text: z.string() });
const gone = z.object({ kind: z.literal('no-such-account') });

// A mail account over a renewing OAuth grant. It never sees a token.
export function createMailFeature(options: MailOptions) {
  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: {},
    migrations: [],
    uses: {
      accounts: secrets.use({
        type: 'account',
        sites: {
          origins: ['https://mail.test'],
          methods: ['GET', 'POST'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        signIn: {
          tokenURL: 'https://accounts.test/token',
          revokeURL: 'https://accounts.test/revoke',
          origins: ['https://accounts.test'],
          clientID: 'nixie-garden',
          clientSecret: {
            read: () => Promise.resolve({ kind: 'present', value: 'client-secret-marrow' }),
          },
        },
      }),
    },
  });

  const accounts = kit.uses.accounts;

  const read = kit.operation({
    description: 'Reads the inbox of an account.',
    input: ACCOUNT,
    output: TEXT,
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: [{ kind: 'host', id: 'mail.test' }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Read the inbox.', fields: [] }),
    apply: (tx, input) => tx.send({ account: input.account }),
    send: {
      intent: ACCOUNT,
      retry: { kind: 'repeatable' },
      waitMs: 30_000,
      attempt: async (intent, context) => {
        const reply = await options.fetch('https://mail.test/inbox', {
          secret: accounts.seal(intent.account),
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
    description: 'Disconnects an account.',
    input: ACCOUNT,
    output: z.null(),
    refusal: gone,
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Disconnect the account.', fields: [] }),
    apply: async (tx, input) => {
      const isRemoved = await accounts.remove(tx, input.account);

      return isRemoved ? done(null) : refuse({ kind: 'no-such-account' as const });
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
    accounts,
    feature: kit.feature({
      operations: { 'mail.read': read, 'mail.disconnect': disconnect },
      workers: [sweep],
    }),
  };
}
