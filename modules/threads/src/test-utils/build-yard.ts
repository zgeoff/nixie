import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

// What the yard's work reaches outside nixie.
export interface YardOutside {
  dig: (bed: string, signal: AbortSignal) => Promise<string>;
  fetch: (page: string, signal: AbortSignal) => Promise<string>;

  // Hears each planting, in the transaction that keeps it.
  plant: (seed: string) => Promise<void> | void;
}

const BED = z.object({ bed: z.string() });
const PAGE = z.object({ page: z.string() });
const SEED = z.object({ seed: z.string() });
const CODE = z.object({ code: z.string() });

// Work for threads to ask for: dig reaches outside in its prepare, fetch through a send, plant stays
// inside and keeps one event each time it runs, unlock returns a secret that nixie keeps no copy of,
// measure returns a value that no JSON schema describes, and forget erases a fetched page.
export function buildYard(outside: YardOutside) {
  const kit = defineFeature<object>()({
    name: 'yard',
    subjects: {
      page: { shortIDPrefix: 'pge', forget: 'plain' },
      seed: { shortIDPrefix: 'sed', forget: 'plain' },
    },
    migrations: [],
  });

  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  return kit.feature({
    operations: {
      'yard.dig': kit.operation({
        description: 'Digs a bed.',
        input: BED,
        output: z.string(),
        impact: () => impact,
        describe: (input) => ({ sentence: `Dig ${input.bed}`, fields: [] }),
        prepare: (input, context) => outside.dig(input.bed, context.signal),
        apply: (_tx, _input, dug) => Promise.resolve(done(dug)),
      }),
      'yard.fetch': kit.operation({
        description: 'Fetches a page.',
        input: PAGE,
        output: z.string(),
        impact: () => ({
          ...impact,
          destinations: [{ kind: 'host', id: 'garden.test' }],
          uses: [],
          price: 0,
        }),
        describe: (input) => ({ sentence: `Fetch ${input.page}`, fields: [] }),
        apply: (tx, input) => tx.send({ page: input.page }),
        send: {
          intent: PAGE,
          retry: { kind: 'repeatable' },
          waitMs: 60_000,
          attempt: (intent, context) => outside.fetch(intent.page, context.signal),
          record: async (tx, intent, outcome) => {
            const text = outcome.kind === 'done' ? outcome.sent : null;

            if (text !== null) {
              await tx.append({
                kind: 'yard.fetched',
                subject: { type: 'yard.page', id: intent.page },
                copies: [],
                payload: { text },
              });
            }

            return text === null ? undefined : done(text);
          },
        },
      }),
      'yard.plant': kit.operation({
        description: 'Plants a seed.',
        input: SEED,
        output: z.string(),
        impact: () => impact,
        describe: (input) => ({ sentence: `Plant ${input.seed}`, fields: [] }),
        apply: async (tx, input) => {
          await tx.append({ kind: 'yard.planted', subject: { type: 'yard.seed', id: input.seed } });
          await outside.plant(input.seed);

          return done(`planted ${input.seed}`);
        },
      }),
      'yard.unlock': kit.operation({
        description: 'Opens the shed, and returns its new code.',
        input: BED,
        output: CODE,
        secret: { output: ['code'] },
        impact: () => impact,
        describe: (input) => ({ sentence: `Open the shed by ${input.bed}`, fields: [] }),
        apply: () => Promise.resolve(done({ code: 'oak-elm' })),
      }),
      'yard.measure': kit.operation({
        description: 'Measures a bed, and returns the tape it used.',
        input: BED,
        output: z.custom<{ readonly lengthCm: number }>(),
        impact: () => impact,
        describe: (input) => ({ sentence: `Measure ${input.bed}`, fields: [] }),
        apply: () => Promise.resolve(done({ lengthCm: 120 })),
      }),
      'yard.forget': kit.operation({
        description: 'Forgets a page.',
        input: PAGE,
        output: z.null(),
        impact: () => impact,
        describe: (input) => ({ sentence: `Forget ${input.page}`, fields: [] }),
        apply: async (tx, input) => {
          await tx.forget({ type: 'yard.page', id: input.page });

          return done(null);
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'pages',
        version: 1,
        kinds: ['yard.fetched', 'yard.planted'],
        reset: async () => {},
        apply: async () => {},
        forget: async () => {},
      }),
    ],
  });
}
