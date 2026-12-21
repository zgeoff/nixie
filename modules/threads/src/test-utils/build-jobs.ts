import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { threads } from '../threads.ts';
import type { Desk } from './build-desk.ts';

const START = z.object({ name: z.string(), brief: z.string() });
const NOTE = z.object({ job: z.string(), words: z.string() });

// A typed message whose value holds a text field, as a late result's can.
const memo = threads.messages.type({ value: z.object({ text: z.string() }) });

// Work that runs in a thread of its own, as tasks do. start opens the desk a thread for the job and
// briefs it with words that copy the job. note returns its words and writes on the job, so its
// result draws on the job.
export function buildJobs(desk: Desk) {
  const kit = defineFeature<object>()({
    name: 'jobs',
    subjects: { job: { shortIDPrefix: 'job' } },
    migrations: [],
    uses: { messages: threads.messages.use({ memo }) },
  });

  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  const feature = kit.feature({
    operations: {
      'jobs.start': kit.operation({
        description: 'Starts a job.',
        input: START,
        output: z.string(),
        impact: () => impact,
        describe: (input) => ({ sentence: `Start the job ${input.name}`, fields: [] }),
        apply: async (tx, input) => {
          const job = tx.newSubject('jobs.job');

          await tx.append({ kind: 'jobs.started', subject: job });
          await desk.work.open(tx.wired, { id: job.id, name: input.name, cause: [job] });

          await desk.messages.deliver(tx.wired, job.id, 'text', {
            key: 'brief',
            value: { text: input.brief },
            copies: [job],
            wake: false,
          });

          return done(job.id);
        },
      }),
      'jobs.note': kit.operation({
        description: 'Notes something on a job.',
        input: NOTE,
        output: z.string(),
        impact: () => impact,
        describe: () => ({ sentence: 'Note on the job', fields: [] }),
        apply: async (tx, input) => {
          await tx.append({ kind: 'jobs.noted', subject: { type: 'jobs.job', id: input.job } });

          return done(input.words);
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'jobs',
        version: '1',
        kinds: ['jobs.started', 'jobs.noted'],
        reset: async () => {},
        apply: async () => {},
        forget: async () => {},
      }),
    ],
  });

  return { feature, messages: kit.uses.messages };
}
