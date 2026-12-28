import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

const LETTER = z.object({ to: z.string() });
const POSTED = z.object({ posted: z.boolean() });

// A letterbox whose line drops once a letter has left, with no way to ask what arrived and no safe
// retry, so nothing can tell whether the letter went. left holds each letter that did leave.
export function buildDroppedLineFeature() {
  const left: string[] = [];
  const kit = defineFeature<object>()({ name: 'letterbox', subjects: {}, migrations: [] });

  const feature = kit.feature({
    operations: {
      'letterbox.post': kit.operation({
        description: 'Posts a letter.',
        input: LETTER,
        output: POSTED,
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'host', id: 'letters.example' }],
          contacts: [],
          widensAccess: false,
          uses: [],
          price: 0,
        }),
        describe: (input) => ({ sentence: `Post a letter to ${input.to}`, fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: LETTER,
          retry: { kind: 'never' },
          attempt: (intent) => {
            left.push(intent.to);

            return Promise.reject(new Error('the line dropped'));
          },
          record: (_tx, _intent, outcome) => {
            const answer = outcome.kind === 'done' ? done({ posted: true }) : undefined;

            return Promise.resolve(answer);
          },
        },
      }),
    },
  });

  return { feature, left };
}
