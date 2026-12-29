import { defineFeature } from '@heynixie/kernel';
import type { Reach, Scope, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { threads } from '../threads.ts';
import type { RunnerOptions, Step, StepEnd } from '../types.ts';

export interface BenchTables {
  bench_results: {
    seq: number;
    thread_id: string;
    body: string;
  };
}

export interface BenchScope extends Scope {
  readonly name: 'bench';
  readonly tables: BenchTables;
  readonly subjects: 'bench.job' | 'bench.result';
}

export interface BenchOptions {
  // Runs at each named moment of a step, so a test can crash nixie there.
  readonly at?: (moment: string) => Promise<void>;

  // Replaces the planting step, for a test that drives the step itself.
  readonly runStep?: (step: Step<BenchScope>) => Promise<StepEnd | void>;

  // What the bench does for a thread about to step between runs.
  readonly onWoken?: (tx: WriteTx<BenchScope>, threadID: string) => Promise<void>;

  // The places a step's network goes to.
  readonly reaches?: () => readonly Reach[];

  // How many threads run at once, one by default, and the slots kept for the user, none by default.
  readonly slots?: number;
  readonly userSlots?: number;

  // What goes on of the bench's threads in a pause of all of nixie, as for a call.
  readonly runsWhileHeld?: RunnerOptions<BenchScope>['runsWhileHeld'];
}

export type Bench = ReturnType<typeof buildBench>;

const resultSchema = z.object({ threadID: z.string(), body: z.string() });

// A runner that acts before it keeps anything: each step plants peas under one key, then takes what
// woke it and keeps the result in one commit.
export function buildBench(options: BenchOptions) {
  const at = options.at ?? (() => Promise.resolve());

  const runPlantStep = async (step: Step<BenchScope>): Promise<void> => {
    const unread = await step.unread();
    const result = await step.act('call-1', 'yard.plant', { seed: 'peas' });

    await at('after-act');

    const shown = { kind: result.kind, ...('value' in result ? { value: result.value } : {}) };

    await step.commit(async (tx) => {
      await tx.take(unread);

      await tx.append({
        kind: 'bench.kept',
        subject: tx.newSubject('bench.result'),
        clear: { threadID: step.thread.id, body: `yard.plant: ${JSON.stringify(shown)}` },
      });
    });
  };

  const kit = defineFeature<BenchTables>()({
    name: 'bench',
    subjects: {
      job: { shortIDPrefix: 'bnj', forget: 'plain' },
      result: { shortIDPrefix: 'bnr', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-results',
        up: async (db) => {
          await sql`CREATE TABLE bench_results (
            seq INTEGER PRIMARY KEY, thread_id TEXT NOT NULL, body TEXT NOT NULL
          ) STRICT`.execute(db);
        },
      },
    ],
    uses: {
      messages: threads.messages.use({}),
      work: threads.runners.use<BenchScope>({
        slots: options.slots ?? 1,
        ...(options.userSlots === undefined ? {} : { userSlots: options.userSlots }),
        runStep: (step) => (options.runStep ?? runPlantStep)(step),
        onWoken: (tx, threadID) => options.onWoken?.(tx, threadID) ?? Promise.resolve(),
        ...(options.reaches === undefined ? {} : { reaches: options.reaches }),
        ...(options.runsWhileHeld === undefined ? {} : { runsWhileHeld: options.runsWhileHeld }),
      }),
    },
  });

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'results',
        version: 1,
        kinds: ['bench.kept'],
        reset: async (db) => {
          await db.deleteFrom('bench_results').execute();
        },
        apply: async (db, event) => {
          const kept = resultSchema.parse(event.clear);

          await db
            .insertInto('bench_results')
            .values({ seq: event.seq, thread_id: kept.threadID, body: kept.body })
            .execute();
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,
    messages: kit.uses.messages,
    work: kit.uses.work,
    runPlantStep,
    readResults: async (tx: Pick<WriteTx<BenchScope>, 'db'>, threadID: string) => {
      const rows = await tx.db
        .selectFrom('bench_results')
        .select('body')
        .where('thread_id', '=', threadID)
        .orderBy('seq')
        .execute();

      return rows.map((row) => row.body);
    },
  };
}
