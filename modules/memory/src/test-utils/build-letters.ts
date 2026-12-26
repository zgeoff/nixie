import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

const letterInput = z.object({
  letter: z.object({ type: z.literal('letters.letter'), id: z.string() }),
});

// A second feature whose letters a memory item can cite, so a test can forget what an item cites.
export function buildLetters() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'letters',
    subjects: { letter: { shortIDPrefix: 'let', forget: 'plain' } },
    migrations: [],
  });

  // The log takes only kinds a projection lists; letters keep no table of their own.
  const sent = kit.projection({
    name: 'sent',
    version: 1,
    kinds: ['letters.letter-sent'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const forget = kit.operation({
    description: 'Forgets a letter.',
    input: letterInput,
    output: z.object({ erased: z.int() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Forget a letter', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const result = await tx.forget(input.letter);

      return done({ erased: result.erasedEvents });
    },
  });

  return kit.feature({ operations: { 'letters.forget': forget }, projections: [sent] });
}
