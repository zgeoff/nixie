import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import type { Scope } from '../../types.ts';

// What the tests set and read of the world outside the pump.
export interface PumpOutside {
  // Rejects to be refused for now; the send tries again later.
  water: (bed: string, attempt: number) => Promise<string>;
  prepare: () => Promise<void>;
  sentence: string;
  expiresAtMs: number | null;
  readonly watered: string[];
  readonly sown: string[];
  readonly rounds: string[];
}

export interface PumpScope extends Scope {
  readonly name: 'pump';
  readonly tables: object;
  readonly subjects: 'pump.job' | 'pump.engine' | 'pump.bed';
}

const BED = z.object({ bed: z.string() });
const SOWN = z.object({ bedID: z.string() });
const ENGINE = { type: 'pump.engine', id: 'engine-1' } as const;

// Waters through a send, and sows inside nixie after a prepare. Both use the garden's one pump. Its
// worker counts each round it runs, and a job it opens is a subject nixie knows.
export function buildTestPump(outside: PumpOutside) {
  const kit = defineFeature<object>()({
    name: 'pump',
    subjects: {
      job: { shortIDPrefix: 'job', forget: 'plain' },
      engine: { shortIDPrefix: 'eng', forget: 'plain' },
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
    },
    migrations: [],
  });

  return kit.feature({
    projections: [
      kit.projection({
        name: 'jobs',
        version: 1,
        kinds: ['pump.job-opened', 'pump.bed-sown'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    workers: [
      kit.worker({
        name: 'tick',
        everyMs: 3_600_000,
        work: () => {
          outside.rounds.push('tick');

          return Promise.resolve();
        },
      }),
    ],
    operations: {
      'pump.water': kit.operation({
        description: 'Waters a bed.',
        input: BED,
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'host', id: 'pump.test' }],
          widensAccess: false,
          uses: [ENGINE],
          price: 0,
        }),
        describe: (input) => ({ sentence: `${outside.sentence} ${input.bed}`, fields: [] }),
        apply: (tx, input) => tx.send({ bed: input.bed }),
        send: {
          intent: BED,
          retry: { kind: 'never' },
          attempt: async (intent, context) => {
            outside.watered.push(intent.bed);

            try {
              return await outside.water(intent.bed, context.attempt);
            } catch {
              throw new SendRefusedError('busy', { changed: 'nothing', canClear: true });
            }
          },
          record: (_tx, _intent, outcome) => {
            const watered = outcome.kind === 'done' ? done(String(outcome.sent)) : undefined;

            return Promise.resolve(watered);
          },
        },
      }),
      'pump.sow': kit.operation({
        description: 'Sows a bed.',
        input: BED,
        output: SOWN,
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
          uses: [ENGINE],
        }),
        describe: (input) => ({ sentence: `${outside.sentence} ${input.bed}`, fields: [] }),
        expiresAtMs: () => outside.expiresAtMs,
        prepare: async () => {
          await outside.prepare();

          return 'ready';
        },
        apply: async (tx, input) => {
          const bed = tx.newSubject('pump.bed');

          await tx.append({
            kind: 'pump.bed-sown',
            subject: bed,
            copies: [],
            payload: { bed: input.bed },
          });

          outside.sown.push(input.bed);

          return done({ bedID: bed.id });
        },
      }),
    },
  });
}
