import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

interface Job {
  // Settles once the job is under way.
  readonly begun: PromiseWithResolvers<void>;
  readonly finish: PromiseWithResolvers<void>;
}

export interface YardJobs {
  // Each letter that left, by whom it is for, in order.
  readonly posted: string[];

  // Each bed whose digging began, in order.
  readonly started: string[];

  // The job of one bed or one letter, by its name. Both sides may ask first.
  readonly get: (name: string) => Job;
}

export function createYardJobs(): YardJobs {
  const jobs = new Map<string, Job>();

  return {
    posted: [],
    started: [],
    get: (name) => {
      const known = jobs.get(name);

      if (known !== undefined) {
        return known;
      }

      const job = { begun: Promise.withResolvers<void>(), finish: Promise.withResolvers<void>() };

      jobs.set(name, job);

      return job;
    },
  };
}

const CHANGES = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

// How long a call waits for its letter before it goes on.
export const LETTER_WAIT_MS = 5000;

// A feature with slow work for the assistant: a bed to dig, which ends when the test says so, and a
// letter, which leaves one at a time. The jobs live outside it, so they last through a restart.
export function buildYard(jobs: YardJobs) {
  const kit = defineFeature<object>()({
    name: 'yard',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const dig = kit.operation({
    description: 'Digs a bed.',
    toolName: 'yard_dig',
    input: z.object({ bed: z.string() }),
    output: z.object({ dug: z.string() }),
    impact: () => CHANGES,
    describe: (input) => ({ sentence: `Dig the ${input.bed} bed`, fields: [] }),
    prepare: async (input) => {
      const job = jobs.get(input.bed);

      jobs.started.push(input.bed);
      job.begun.resolve();

      await job.finish.promise;

      return null;
    },
    apply: (_tx, input) => Promise.resolve(done({ dug: input.bed })),
  });

  const mail = kit.operation({
    description: 'Posts a letter.',
    toolName: 'yard_mail',
    input: z.object({ to: z.string() }),
    output: z.object({ to: z.string() }),
    impact: () => ({
      ...CHANGES,
      destinations: [{ kind: 'service', id: 'post' }],
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Mail the seed list to ${input.to}`, fields: [] }),
    apply: (tx, input) => tx.send({ to: input.to }),
    send: {
      intent: z.object({ to: z.string() }),
      retry: { kind: 'repeatable' },
      waitMs: LETTER_WAIT_MS,
      lane: () => ({ name: 'post', atOnce: 1 }),
      attempt: async (intent, context) => {
        const job = jobs.get(intent.to);
        const stopped = Promise.withResolvers<never>();

        context.signal.addEventListener('abort', () => {
          stopped.reject(new Error('the post stopped'));
        });

        jobs.posted.push(intent.to);
        job.begun.resolve();

        await Promise.race([job.finish.promise, stopped.promise]);

        return { to: intent.to };
      },
      record: (_tx, intent, outcome) => {
        const result = outcome.kind === 'done' ? done({ to: intent.to }) : undefined;

        return Promise.resolve(result);
      },
    },
  });

  return kit.feature({ operations: { 'yard.dig': dig, 'yard.mail': mail } });
}
