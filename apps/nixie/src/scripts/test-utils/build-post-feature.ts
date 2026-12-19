import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

// The letter's text gets another name, the letter gets a field with a default, the letter goes, or the
// box gives its count another name.
export type PostUpgrade = 'renamed' | 'stamped' | 'gone' | 'reshaped';

export interface PostPlan {
  // Where letters go.
  readonly serviceURL: string;
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;

  // How this feature changed since the script started, as an upgrade would change it. Left out, not
  // at all.
  readonly upgrade?: PostUpgrade;
}

export function listPostOperations(upgrade: PostUpgrade | undefined): readonly string[] {
  const rest = ['post.code', 'post.box', 'post.telegram'];

  return upgrade === 'gone' ? rest : ['post.letter', ...rest];
}

const NOTHING = z.object({});
const CODE = z.object({ code: z.string() });
const LETTERS = z.object({ letters: z.number() });
const COUNT = z.object({ count: z.number() });
const BOX = z.union([LETTERS, COUNT]);
const TELEGRAM = z.object({ text: z.string() });

const ANY_LETTER = z.object({
  to: z.string(),
  text: z.string().exactOptional(),
  body: z.string().exactOptional(),
  stamp: z.string().exactOptional(),
});

// A stand-in feature whose letters leave nixie, so the starter rules ask about each one.
export function buildPostFeature(plan: PostPlan) {
  const lettersURL = new URL('/letters', plan.serviceURL);

  const kit = defineFeature<object>()({ name: 'post', subjects: {}, migrations: [] });

  return kit.feature({
    operations: {
      ...(plan.upgrade === 'gone'
        ? {}
        : {
            'post.letter': kit.operation({
              description: 'Sends a letter.',
              input: pickLetterInput(plan.upgrade),
              output: z.string(),
              impact: (input) => ({
                changesData: true,
                undoable: false,
                destinations: [{ kind: 'address', id: input.to }],
                widensAccess: false,
              }),
              describe: (input) => ({ sentence: `Send a letter to ${input.to}`, fields: [] }),
              apply: (tx, input) => tx.send(input),
              send: {
                intent: ANY_LETTER,
                retry: { kind: 'with-key', windowMs: 60_000 },
                waitMs: 2000,
                attempt: async (intent, context) => {
                  const reply = await plan.fetch(lettersURL, {
                    method: 'POST',
                    headers: { 'idempotency-key': context.key },
                    body: JSON.stringify(intent),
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
          }),

      'post.box': kit.operation({
        description: 'Counts the letters in the box.',
        input: NOTHING,
        output: BOX,
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Count the letters', fields: [] }),
        apply: () => {
          const box = plan.upgrade === 'reshaped' ? { count: 9 } : { letters: 4 };

          return Promise.resolve(done(box));
        },
      }),

      // It goes once. When its one attempt is cut off, nobody can say whether it arrived.
      'post.telegram': kit.operation({
        description: 'Sends a telegram.',
        input: TELEGRAM,
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [{ kind: 'address', id: 'wren@garden.test' }],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Send a telegram', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: TELEGRAM,
          retry: { kind: 'never' },
          waitMs: 2000,
          attempt: async () => {
            await plan.fetch(new URL('/telegrams', plan.serviceURL), { method: 'POST' });

            return 'sent';
          },
          record: (_tx, _intent, outcome) => {
            const sent = outcome.kind === 'done' ? done('sent') : undefined;

            return Promise.resolve(sent);
          },
        },
      }),

      // Its result is a secret, which nixie keeps only as a digest.
      'post.code': kit.operation({
        description: 'Gives the code of the post box.',
        input: NOTHING,
        output: CODE,
        secret: { output: ['code'] },
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Give the code', fields: [] }),
        apply: async () => {
          await plan.fetch(new URL('/code', plan.serviceURL), {});

          return done({ code: '4821' });
        },
      }),
    },
  });
}

const LETTER = z.object({ to: z.string(), text: z.string() });
const RENAMED_LETTER = z.object({ to: z.string(), body: z.string() });
const STAMP = z.string().default('plain');
const STAMPED_LETTER = LETTER.extend({ stamp: STAMP });

function pickLetterInput(upgrade: PostUpgrade | undefined): z.ZodType<z.infer<typeof ANY_LETTER>> {
  if (upgrade === 'renamed') {
    return RENAMED_LETTER;
  }

  return upgrade === 'stamped' ? STAMPED_LETTER : LETTER;
}
