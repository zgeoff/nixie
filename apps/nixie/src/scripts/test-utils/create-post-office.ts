import { defineFeature } from '@heynixie/kernel';
import { z } from 'zod';

const parcel = z.strictObject({ to: z.string() });

// A feature with one operation, post.send, whose service answers when the test says. It outlives a
// restart of nixie, as a service does.
export function createPostOffice() {
  const answered = Promise.withResolvers<string>();
  const sent: string[] = [];

  return {
    // Who each parcel went to, in order.
    sent,

    // Answers each parcel, also one that waits.
    answer: (receipt: string): void => {
      answered.resolve(receipt);
    },

    // A new one for each start of nixie.
    buildFeature: () => {
      const kit = defineFeature<object>()({ name: 'post', subjects: {}, migrations: [] });

      const send = kit.operation({
        description: 'Posts a parcel, and returns its receipt.',
        input: parcel,
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'host', id: 'post.test' }],
          widensAccess: false,
          uses: [],
          price: 0,
        }),
        describe: (input) => ({ sentence: `Post a parcel to ${input.to}.`, fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: parcel,
          retry: { kind: 'never' },
          lane: () => ({ name: 'post', atOnce: 1 }),
          attempt: (intent, context) => {
            const aborted = Promise.withResolvers<never>();

            context.signal.addEventListener('abort', () => {
              aborted.reject(new Error('the post office hung up'));
            });

            sent.push(intent.to);

            return Promise.race([answered.promise, aborted.promise]);
          },
          record: () => Promise.resolve(),
        },
      });

      return kit.feature({ operations: { 'post.send': send } });
    },
  };
}
