import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import type { RetryRule, Scope } from '../../types.ts';

export interface PumpOutside {
  // Throw 'busy' to be refused for now.
  water: (bed: string, attempt: number) => Promise<string>;
  prepare: () => Promise<void>;
  sentence: string;
  retry: RetryRule;
  expiresAtMs: number | null;
  readonly watered: string[];
  readonly sown: string[];
  readonly rounds: string[];
}

export interface PumpScope extends Scope {
  readonly name: 'pump';
  readonly tables: object;
  readonly subjects: 'pump.job' | 'pump.engine';
}

const BED = z.object({ bed: z.string() });

// Waters through a send, and sows inside nixie after a prepare. Both use the garden's one pump.
export function buildTestPump(outside: PumpOutside) {
  const kit = defineFeature<object>()({
    name: 'pump',
    subjects: { job: { shortIDPrefix: 'j' }, engine: { shortIDPrefix: 'e' } },
    migrations: [],
  });

  return kit.feature({
    projections: [
      kit.projection({
        name: 'jobs',
        version: '1',
        kinds: ['pump.job-opened'],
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
          uses: [{ type: 'pump.engine', id: 'engine-1' }],
        }),
        describe: (input) => ({ sentence: `${outside.sentence} ${input.bed}`, fields: [] }),
        apply: (tx, input) => tx.send({ bed: input.bed }),
        send: {
          intent: BED,
          retry: outside.retry,
          attempt: async (intent, context) => {
            outside.watered.push(intent.bed);

            try {
              return await outside.water(intent.bed, context.attempt);
            } catch {
              throw new SendRefusedError('busy', { canClear: true });
            }
          },
          record: (_tx, _intent, outcome) => {
            const watered =
              outcome.kind === 'done' && outcome.sent !== null ? done(outcome.sent) : undefined;

            return Promise.resolve(watered);
          },
        },
      }),
      'pump.sow': kit.operation({
        description: 'Sows a bed.',
        input: BED,
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
          uses: [{ type: 'pump.engine', id: 'engine-1' }],
        }),
        describe: (input) => ({ sentence: `${outside.sentence} ${input.bed}`, fields: [] }),
        expiresAtMs: () => outside.expiresAtMs,
        prepare: async () => {
          await outside.prepare();

          return 'ready';
        },
        apply: (_tx, input) => {
          outside.sown.push(input.bed);

          return Promise.resolve(done(`sowed ${input.bed}`));
        },
      }),
    },
  });
}
