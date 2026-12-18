import { defineFeature, done } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { messages } from '../messages.ts';
import { messageType } from '../messages/message-type.ts';
import { lateResult, runStopped, text } from '../messages/own-types.ts';
import { runner } from '../runner.ts';
import type { Step } from '../types.ts';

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
  readonly subjects: 'crew.run';
}

export type Crew = ReturnType<typeof buildCrew>;

export const agentSaid = messageType({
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
};

// A runner like the coding agent: no model, an outside session, and one commit for each step.
export function buildCrew(
  session: CrewSession,
  at: (moment: string) => Promise<void> = () => Promise.resolve(),
) {
  const kit = defineFeature<CrewTables>()({
    name: 'crew',
    subjects: { run: { shortIDPrefix: 'c' } },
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
      threads: messages({ agentSaid }),
      work: runner<CrewScope>({
        kind: 'crew',
        slots: 1,
        step: (step) => runCrewStep(step),
      }),
    },
  });

  const threads = kit.uses.threads;
  const work = kit.uses.work;

  const runCrewStep = async (step: Step<CrewScope>): Promise<void> => {
    const threadID = step.thread.id;

    const unread = await step.unread();

    const isStopped = unread.some((message) => runStopped.is(message));

    const bound = await step.commit((tx) =>
      tx.db
        .selectFrom('crew_sessions')
        .select('session')
        .where('thread_id', '=', threadID)
        .executeTakeFirst(),
    );

    let current = bound?.session ?? null;
    let isOver = false;
    const said: string[] = [];

    for (const message of unread) {
      if (text.is(message) && message.value !== null) {
        const words = message.value.text;

        // A stopped run starts nothing new, and still has to know what it had begun.
        if (current === null) {
          const spawned = isStopped
            ? await step.findAction(message.id, 'crew.spawn')
            : await step.act(message.id, 'crew.spawn', { brief: words });

          current = spawned?.kind === 'done' ? z.string().parse(spawned.value) : null;
        } else if (!isStopped) {
          await step.act(message.id, 'crew.note', { session: current, words });
        }

        await at('after-act');
      }

      // The session started after the step that asked for it had moved on.
      if (
        lateResult.is(message) &&
        message.value?.operation === 'crew.spawn' &&
        message.value.result.kind === 'done'
      ) {
        current = z.string().parse(message.value.result.value);
      }

      if (agentSaid.is(message) && message.value !== null) {
        said.push(message.value.words);

        isOver ||= message.value.isOver;
      }

      if (runStopped.is(message)) {
        if (current !== null) {
          await step.act(message.id, 'crew.end', { session: current });
        }

        isOver = true;
      }
    }

    const kept = current;

    await step.commit(async (tx) => {
      await tx.take(unread);

      if (kept !== null && bound === undefined) {
        await tx.append({
          kind: 'crew.bound',
          subject: { type: 'crew.run', id: threadID },
          clear: { threadID, session: kept },
        });
      }

      for (const [place, words] of said.entries()) {
        await threads.deliver(tx.wired, 'home', 'text', {
          key: `${unread.at(0)?.id ?? ''}:${String(place)}`,
          value: { text: words, files: [] },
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
        apply: (tx, input) => tx.send({ session: input.session }),
        send: {
          intent: SESSION,
          retry: { kind: 'repeatable' },
          waitMs: 60_000,
          attempt: async (intent) => {
            await session.end(intent.session);

            return null;
          },
          record: (_tx, _intent, outcome) => {
            const told = outcome.kind === 'done' ? done(null) : undefined;

            return Promise.resolve(told);
          },
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'sessions',
        version: '1',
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

  return { feature, threads, work };
}
