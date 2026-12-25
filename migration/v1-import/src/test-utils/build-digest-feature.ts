import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

const digestInput = z.strictObject({ text: z.string() });

// A feature whose one operation gives the digest that its own transactions make of a text.
export function buildDigestFeature() {
  const kit = defineFeature()({ name: 'garden', subjects: {}, migrations: [], uses: {} });

  return kit.feature({
    about: 'digest a text.',
    operations: {
      'garden.digest': kit.operation({
        description: 'Digests a text.',
        input: digestInput,
        output: z.string(),
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Digest a text', fields: [] }),
        apply: (tx, input) => {
          const digest = tx.fingerprint(input.text);

          return Promise.resolve(done(digest));
        },
      }),
    },
    projections: [],
  });
}
