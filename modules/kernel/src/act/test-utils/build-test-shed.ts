import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';

// What the shed's dig reaches outside for, which a test sets: how many digs began, and what one does.
export interface ShedOutside {
  digs: number;
  dig: (signal: AbortSignal) => Promise<string>;
}

// The name the label's one input field has, so a test can rename it across a restart.
export type LabelField = 'name' | 'title';

const CHANGES = { changesData: true, undoable: true, destinations: [], widensAccess: false };
const BED = z.object({ bed: z.string() });
const NOTHING = z.object({});
const CODE = z.object({ code: z.string() });
const JOB = z.object({ job: z.string() });
const NOTE = z.object({ text: z.string(), isPrivate: z.boolean() });

// A shed whose dig reaches outside in prepare, whose unlock gives a secret code, whose stop stops a
// job, whose label takes one field a test can rename, and whose note may be private.
export function buildTestShed(outside: ShedOutside, labelField: LabelField = 'name') {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { job: { shortIDPrefix: 'job' } },
    migrations: [],
  });

  const label = z.object({ [labelField]: z.string() });

  const dig = kit.operation({
    description: 'Digs a bed.',
    input: BED,
    output: z.string(),
    impact: () => CHANGES,
    describe: (input) => ({ sentence: `Dig the ${input.bed} bed.`, fields: [] }),
    prepare: (_input, context) => {
      outside.digs += 1;

      return outside.dig(context.signal);
    },
    apply: (_tx, _input, dug) => Promise.resolve(done(dug)),
  });

  const unlock = kit.operation({
    description: 'Gives the code of the lock.',
    input: NOTHING,
    output: CODE,
    secret: { output: ['code'] },
    impact: () => CHANGES,
    describe: () => ({ sentence: 'Give the code.', fields: [] }),
    apply: () => Promise.resolve(done({ code: '4821' })),
  });

  const stop = kit.operation({
    description: 'Stops a job.',
    input: JOB,
    output: z.null(),
    impact: () => CHANGES,
    describe: () => ({ sentence: 'Stop a job.', fields: [] }),
    apply: async (tx, input) => {
      await tx.stopCause({ type: 'shed.job', id: input.job });

      return done(null);
    },
  });

  const labelShed = kit.operation({
    description: 'Labels the shed.',
    input: label,
    output: z.null(),
    impact: () => CHANGES,
    describe: () => ({ sentence: 'Label the shed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const note = kit.operation({
    description: 'Pins a note to the shed door.',
    input: NOTE,
    output: z.null(),
    impact: () => CHANGES,
    describe: (input) => ({
      sentence: 'Pin a note.',
      fields: [{ label: 'Note', value: input.text }],
    }),
    apply: () => Promise.resolve(done(null)),
    isPrivate: (input) => input.isPrivate,
  });

  return kit.feature({
    operations: {
      'shed.dig': dig,
      'shed.unlock': unlock,
      'shed.stop': stop,
      'shed.label': labelShed,
      'shed.note': note,
    },
  });
}
