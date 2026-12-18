import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';

export interface ShedOutside {
  dig: (signal: AbortSignal) => Promise<string>;
  digs: number;
}

const BED = z.object({ bed: z.string() });
const CODE = z.object({ code: z.string() });
const JOB = z.object({ job: z.string() });

// A shed whose one job reaches outside in prepare, and one whose result is secret.
export function buildTestShed(outside: ShedOutside) {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { job: { shortIDPrefix: 'j' } },
    migrations: [],
  });

  const changes = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  return kit.feature({
    operations: {
      'shed.dig': kit.operation({
        description: 'Digs a bed.',
        input: BED,
        output: z.string(),
        impact: () => changes,
        describe: () => ({ sentence: 'Dig a bed', fields: [] }),
        prepare: (_input, context) => {
          outside.digs += 1;

          return outside.dig(context.signal);
        },
        apply: (_tx, _input, dug) => Promise.resolve(done(dug)),
      }),
      'shed.unlock': kit.operation({
        description: 'Gives the code of the lock.',
        input: z.object({}),
        output: CODE,
        secret: { output: ['code'] },
        impact: () => changes,
        describe: () => ({ sentence: 'Give the code', fields: [] }),
        apply: () => Promise.resolve(done({ code: '4821' })),
      }),
      'shed.stop': kit.operation({
        description: 'Stops a job.',
        input: JOB,
        output: z.null(),
        impact: () => changes,
        describe: () => ({ sentence: 'Stop a job', fields: [] }),
        apply: async (tx, input) => {
          await tx.stopCause({ type: 'shed.job', id: input.job });

          return done(null);
        },
      }),
    },
  });
}
