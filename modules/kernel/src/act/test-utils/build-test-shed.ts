import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';

// What the shed reaches outside for, which a test sets: how many digs began, what one does, how
// many tools the shed holds now, what runs as a count applies, what runs as a note is pinned, and
// what runs once an inspection's record commits.
export interface ShedOutside {
  digs: number;
  dig: (signal: AbortSignal) => Promise<string>;
  tools: number;
  counting: () => void;
  pinning: () => void;
  inspected: () => void;
}

// The name the label's one input field has, so a test can rename it across a restart.
export type LabelField = 'name' | 'title';

const CHANGES = { changesData: true, undoable: true, destinations: [], widensAccess: false };
const READS = { changesData: false, undoable: true, destinations: [], widensAccess: false };
const BED = z.object({ bed: z.string() });
const NOTHING = z.object({});
const CODE = z.object({ code: z.string() });
const JOB = z.object({ job: z.string() });
const NOTE = z.object({ text: z.string(), isPrivate: z.boolean() });
const EVENT = z.object({ eventID: z.string() });

// A shed of test operations: count reads a number the test sets, dig and inspect reach outside in
// prepare, unlock gives a secret, relock takes one, stop stops a job, label takes a field a test can
// rename, and a note, pinned or posted, may be private.
export function buildTestShed(outside: ShedOutside, labelField: LabelField = 'name') {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { job: { shortIDPrefix: 'job', forget: 'plain' } },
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

  // Reads the job note an event holds, so a forget of the job erases the record of the inspection.
  const inspect = kit.operation({
    description: 'Inspects a job note.',
    input: EVENT,
    output: z.string(),
    impact: () => READS,
    describe: () => ({ sentence: 'Inspect a job note.', fields: [] }),
    prepare: (_input, context) => outside.dig(context.signal),
    apply: async (tx, input) => {
      const read = await tx.readPayload(input.eventID);

      tx.afterCommit(outside.inspected);

      return done(read.kind);
    },
  });

  const count = kit.operation({
    description: 'Counts the tools in the shed.',
    input: NOTHING,
    output: z.number(),
    impact: () => READS,
    describe: () => ({ sentence: 'Count the tools.', fields: [] }),
    apply: () => {
      outside.counting();

      return Promise.resolve(done(outside.tools));
    },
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

  const relock = kit.operation({
    description: 'Changes the code of a door.',
    input: z.object({ door: z.string(), code: z.string() }),
    output: z.string(),
    secret: { input: ['code'] },
    impact: () => CHANGES,
    describe: () => ({ sentence: 'Change the code.', fields: [] }),
    apply: (_tx, input) => Promise.resolve(done(input.door)),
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
    apply: () => {
      outside.pinning();

      return Promise.resolve(done(null));
    },
    isPrivate: (input) => input.isPrivate,
  });

  const post = kit.operation({
    description: 'Posts a note to the neighbour.',
    input: NOTE,
    output: z.string(),
    impact: () => ({
      ...CHANGES,
      destinations: [{ kind: 'host', id: 'neighbour.test' }],
      uses: [],
      price: 0,
    }),
    describe: (input) => ({
      sentence: 'Post a note.',
      fields: [{ label: 'Note', value: input.text }],
    }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      retry: { kind: 'never' },
      attempt: () => Promise.resolve('posted'),
      record: (_tx, _intent, outcome) => {
        const posted = outcome.kind === 'done' ? done('posted') : undefined;

        return Promise.resolve(posted);
      },
    },
    isPrivate: (input) => input.isPrivate,
  });

  const jobs = kit.projection({
    name: 'jobs',
    version: 1,
    kinds: ['shed.job-noted'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  return kit.feature({
    projections: [jobs],
    operations: {
      'shed.count': count,
      'shed.inspect': inspect,
      'shed.dig': dig,
      'shed.unlock': unlock,
      'shed.relock': relock,
      'shed.stop': stop,
      'shed.label': labelShed,
      'shed.note': note,
      'shed.post': post,
    },
  });
}
