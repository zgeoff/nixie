import { defineFeature, done, field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { messages } from '@heynixie/threads';
import { z } from 'zod';

const TELL = z.object({
  to: z.string(),
  words: z.string(),
  files: z.array(field.file()).optional(),
});

const LETTER = z.object({ to: z.string(), text: z.string().min(1), html: z.string().optional() });
const inside = { changesData: true, undoable: true, destinations: [], widensAccess: false };

// What the market's threads do beside reading and paying: tell each other things, and send letters
// that the user may edit on the card.
export function buildErrandsFeature(post: (letter: unknown) => Promise<string>) {
  const kit = defineFeature<object>()({
    name: 'errands',
    subjects: { letter: { shortIDPrefix: 'l' } },
    migrations: [],
    uses: { threads: messages({}) },
  });

  return kit.feature({
    operations: {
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
        apply: (tx, input) => tx.send(input),
        send: {
          intent: LETTER,
          retry: { kind: 'never' },
          attempt: (intent) => post(intent),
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
