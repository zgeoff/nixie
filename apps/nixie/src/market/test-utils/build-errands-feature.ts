import { defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { secret } from '@heynixie/secrets';
import type { KeyedFetch } from '@heynixie/secrets';
import { messages } from '@heynixie/threads';
import { z } from 'zod';

const TELL = z.object({
  to: z.string(),
  words: z.string(),
  files: z.array(field.file()).optional(),
});

const LETTER = z.object({ to: z.string(), text: z.string().min(1), html: z.string().optional() });
const POSTING = LETTER.extend({ account: z.string(), site: z.string() });
const ACCOUNT = z.object({ token: z.string(), site: z.string() });
const NO_ACCOUNT = z.object({ kind: z.literal('no-account') });
const inside = { changesData: true, undoable: true, destinations: [], widensAccess: false };

// What the market's threads do beside reading and paying: tell each other things, and send letters
// that the user may edit on the card, with an account of the user's.
export function buildErrandsFeature(fetch: KeyedFetch) {
  const kit = defineFeature<object>()({
    name: 'errands',
    subjects: { letter: { shortIDPrefix: 'l' } },
    migrations: [],
    uses: { threads: messages({}), accounts: secret({ type: 'account' }) },
  });

  return kit.feature({
    operations: {
      'errands.connect': kit.operation({
        description: 'Keeps the account that letters go out with.',
        input: ACCOUNT,
        secret: { input: ['token'] },
        output: z.boolean(),
        impact: () => inside,
        describe: (input) => ({ sentence: `Send letters through ${input.site}`, fields: [] }),
        apply: async (tx, input) => {
          await kit.uses.accounts.put(tx, {
            value: input.token,
            label: input.site,
            sites: {
              origins: [input.site],
              methods: ['POST'],
              placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
            },
          });

          return done(true);
        },
      }),
      'errands.tell': kit.operation({
        description: 'Tells another thread something.',
        input: TELL,
        output: z.string(),
        impact: () => inside,
        describe: (input) => ({ sentence: `Tell ${input.to}: ${input.words}`, fields: [] }),
        apply: async (tx, input) => {
          const told = await kit.uses.threads.deliver(tx.wired, input.to, 'text', {
            key: tx.action.id,
            value: { text: input.words, files: [...(input.files ?? [])] },
            copies: [],
            wake: true,
            from: { thread: getThreadID(tx.action.cause) },
          });

          return done(told.kind);
        },
      }),
      'errands.post': kit.operation({
        description: 'Sends a letter.',
        input: LETTER,
        content: ['text', 'html'],
        output: z.string(),
        impact: (input) => ({
          ...inside,
          undoable: false,
          destinations: [{ kind: 'address', id: input.to }],
        }),
        describe: (input) => ({
          sentence: `Send a letter to ${input.to}`,
          fields: [
            {
              label: 'Text',
              value: input.text,
              edit: { path: ['text'], kind: 'text', clears: [['html']] },
            },
            ...(input.html === undefined ? [] : [{ label: 'As it will look', html: input.html }]),
          ],
        }),
        refusal: NO_ACCOUNT,
        describeRefusal: () => 'No account sends letters yet.',
        apply: async (tx, input) => {
          const accounts = await kit.uses.accounts.list(tx);

          const [account] = accounts.kept;
          const site = account?.sites?.origins[0];

          return account === undefined || site === undefined
            ? refuse({ kind: 'no-account' as const })
            : tx.send({ ...input, account: account.ref, site });
        },
        send: {
          intent: POSTING,
          retry: { kind: 'never' },
          attempt: async (intent, context) => {
            const { account, site, ...letter } = intent;

            const reply = await fetch(`${site}/letters`, {
              key: kit.uses.accounts.key(account),
              method: 'POST',
              body: JSON.stringify(letter),
              signal: context.signal,
            });

            return reply.text();
          },
          record: (_tx, _intent, outcome) => {
            const sent = outcome.kind === 'done' ? done(outcome.sent ?? '') : undefined;

            return Promise.resolve(sent);
          },
        },
      }),
    },
  });
}

function getThreadID(cause: readonly SubjectRef[]): string {
  return cause.find((subject) => subject.type === 'threads.thread')?.id ?? '';
}
