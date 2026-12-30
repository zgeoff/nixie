import { defineFeature, done } from '@heynixie/kernel';
import type { Scope, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { lateResult, text } from '../messages/own-types.ts';
import { threads } from '../threads.ts';
import type { Message, Step } from '../types.ts';

// The outside agent the crew passes work to. Each call gets a key that is the same on a repeat.
export interface CrewSession {
  readonly spawn: (brief: string, key: string) => Promise<string>;
}

export interface CrewTables {
  crew_sessions: { thread_id: string; session: string };
}

export interface CrewScope extends Scope {
  readonly name: 'crew';
  readonly tables: CrewTables;
  readonly subjects: 'crew.job' | 'crew.run';
}

export type Crew = ReturnType<typeof buildCrew>;

const boundSchema = z.object({ threadID: z.string(), session: z.string() });
const BRIEF = z.object({ brief: z.string() });

// A runner like the coding agent: no model, an outside session that the first message of a thread
// starts, and one commit for each step.
export function buildCrew(
  session: CrewSession,
  at: (moment: string) => Promise<void> = () => Promise.resolve(),
) {
  const kit = defineFeature<CrewTables>()({
    name: 'crew',
    subjects: {
      job: { shortIDPrefix: 'job', forget: 'plain' },
      run: { shortIDPrefix: 'crn', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-sessions',
        up: async (db) => {
          await sql`CREATE TABLE crew_sessions (thread_id TEXT PRIMARY KEY, session TEXT NOT NULL) STRICT`.execute(
            db,
          );
        },
      },
    ],
    uses: {
      work: threads.runners.use<CrewScope>({
        slots: 1,
        runStep: (step) => runCrewStep(step),
      }),
    },
  });

  const runCrewStep = async (step: Step<CrewScope>): Promise<void> => {
    const threadID = step.thread.id;

    const unread = await step.unread();

    const bound = await step.commit((tx) =>
      tx.db
        .selectFrom('crew_sessions')
        .select('session')
        .where('thread_id', '=', threadID)
        .executeTakeFirst(),
    );

    let current = bound?.session ?? null;

    for (const message of unread) {
      if (text.is(message) && message.value !== null && current === null) {
        const spawned = await step.act(message.id, 'crew.spawn', { brief: message.value.text });

        current = spawned.kind === 'done' ? z.string().parse(spawned.value) : null;

        await at('after-act');
      }

      // The session started after the step that asked for it had moved on.
      if (isSpawned(message)) {
        current = z.string().parse(message.value.result.value);
      }
    }

    const kept = current;

    await step.commit(async (tx) => {
      await tx.take(unread);

      if (kept !== null && bound === undefined) {
        await tx.append({
          kind: 'crew.bound',
          subject: { type: 'crew.job', id: threadID },
          clear: { threadID, session: kept },
        });
      }
    });

    await at('after-commit');
  };

  const feature = kit.feature({
    operations: {
      'crew.spawn': kit.operation({
        description: 'Starts the outside agent.',
        input: BRIEF,
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'agent', id: 'crew' }],
          widensAccess: false,
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Start the agent', fields: [] }),
        apply: (tx, input) => tx.send({ brief: input.brief }),
        send: {
          intent: BRIEF,
          retry: { kind: 'with-key', windowMs: 86_400_000 },
          waitMs: 60_000,
          attempt: (intent, context) => session.spawn(intent.brief, context.key),
          record: (_tx, _intent, outcome) => {
            const started =
              outcome.kind === 'done' && outcome.sent !== null ? done(outcome.sent) : undefined;

            return Promise.resolve(started);
          },
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'sessions',
        version: 1,
        kinds: ['crew.bound'],
        reset: async (db) => {
          await db.deleteFrom('crew_sessions').execute();
        },
        apply: async (db, event) => {
          const bound = boundSchema.parse(event.clear);

          await db
            .insertInto('crew_sessions')
            .values({ thread_id: bound.threadID, session: bound.session })
            .execute();
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,
    work: kit.uses.work,
    readSessions: async (tx: Pick<WriteTx<CrewScope>, 'db'>) => {
      const rows = await tx.db
        .selectFrom('crew_sessions')
        .select('session')
        .orderBy('thread_id')
        .execute();

      return rows.map((row) => row.session);
    },
  };
}

interface SpawnResult {
  readonly operation: string;
  readonly result: { readonly kind: 'done'; readonly value: unknown };
}

// A late result that says the outside session started.
function isSpawned(message: Message): message is Message<SpawnResult> & { value: SpawnResult } {
  return (
    lateResult.is(message) &&
    message.value?.operation === 'crew.spawn' &&
    message.value.result.kind === 'done'
  );
}
