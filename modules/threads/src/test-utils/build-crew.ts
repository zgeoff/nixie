import { defineFeature, done } from '@heynixie/kernel';
import type { Scope, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { lateResult, runStopped, text } from '../messages/own-types.ts';
import { threads } from '../threads.ts';
import type { Message, Step } from '../types.ts';

// The outside agent the crew passes work to. Each call gets a key that is the same on a repeat.
export interface CrewSession {
  readonly spawn: (brief: string, key: string) => Promise<string>;
  readonly note: (session: string, words: string, key: string) => Promise<void>;
  readonly end: (session: string) => Promise<void>;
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

// What the outside agent said back.
const crewSaid = threads.messages.type({
  value: z.object({ words: z.string(), isOver: z.boolean() }),
});

const boundSchema = z.object({ threadID: z.string(), session: z.string() });
const BRIEF = z.object({ brief: z.string() });
const NOTE = z.object({ session: z.string(), words: z.string() });
const SESSION = z.object({ session: z.string() });

const OUTSIDE = {
  changesData: true,
  undoable: false,
  destinations: [{ kind: 'agent', id: 'crew' }],
  widensAccess: false,
  uses: [],
  price: 0,
};

// A runner like the coding agent: no model, an outside session, and one commit for each step.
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
      threads: threads.messages.use({ crewSaid }),
      work: threads.runners.use<CrewScope>({
        slots: 1,
        runStep: (step) => runCrewStep(step),
      }),
    },
  });

  const messages = kit.uses.threads;
  const work = kit.uses.work;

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

    // A stopped run starts nothing new, and still has to know what it had begun.
    const isStopped = unread.some((message) => runStopped.is(message));
    let current = bound?.session ?? null;
    let isOver = false;

    // A session the stopped run had asked for that is still starting, so the thread waits for it.
    let isStarting = false;
    let endKey: string | null = null;
    const said: string[] = [];

    for (const message of unread) {
      if (text.is(message) && message.value !== null) {
        const words = message.value.text;

        if (current === null) {
          const spawned = isStopped
            ? await step.findAction(message.id, 'crew.spawn')
            : await step.act(message.id, 'crew.spawn', { brief: words });

          current = spawned?.kind === 'done' ? z.string().parse(spawned.value) : null;
          isStarting = isStopped && (spawned?.kind === 'sending' || spawned?.kind === 'asked');
        } else if (!isStopped) {
          await step.act(message.id, 'crew.note', { session: current, words });
        }

        await at('after-act');
      }

      // The session started after the step that asked for it had moved on. With no run, the work
      // it was for is over.
      if (isSpawned(message)) {
        current = z.string().parse(message.value.result.value);
        isStarting = false;

        if (step.thread.run === null) {
          endKey = message.id;
        }
      }

      if (crewSaid.is(message) && message.value !== null) {
        said.push(message.value.words);

        isOver ||= message.value.isOver;
      }

      if (runStopped.is(message)) {
        endKey = message.id;
      }
    }

    if (endKey !== null && current !== null) {
      await step.act(endKey, 'crew.end', { session: current });
    }

    isOver ||= endKey !== null && !isStarting;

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

      for (const [place, words] of said.entries()) {
        await messages.deliver(tx.wired, 'home', 'text', {
          key: `${unread.at(0)?.id ?? ''}:${String(place)}`,
          value: { text: words },
          copies: [],
          wake: true,
          from: { thread: threadID },
        });
      }

      if (isOver) {
        await work.finish(tx.wired, threadID, { leave: 'ended' });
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
        impact: () => OUTSIDE,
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
      'crew.note': kit.operation({
        description: 'Tells the outside agent something.',
        input: NOTE,
        output: z.null(),
        impact: () => OUTSIDE,
        describe: () => ({ sentence: 'Tell the agent', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: NOTE,
          retry: { kind: 'with-key', windowMs: 86_400_000 },
          waitMs: 60_000,
          attempt: async (intent, context) => {
            await session.note(intent.session, intent.words, context.key);

            return null;
          },
          record: (_tx, _intent, outcome) => {
            const told = outcome.kind === 'done' ? done(null) : undefined;

            return Promise.resolve(told);
          },
        },
      }),
      'crew.end': kit.operation({
        description: 'Ends the outside agent.',
        input: SESSION,
        output: z.null(),
        impact: () => OUTSIDE,
        describe: () => ({ sentence: 'End the agent', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: SESSION,
          retry: { kind: 'repeatable' },
          waitMs: 60_000,
          attempt: async (intent) => {
            await session.end(intent.session);

            return null;
          },
          record: (_tx, _intent, outcome) => {
            const ended = outcome.kind === 'done' ? done(null) : undefined;

            return Promise.resolve(ended);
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
    messages,
    work,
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
