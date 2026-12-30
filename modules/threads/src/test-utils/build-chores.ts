import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, Scope } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { text } from '../messages/own-types.ts';
import { threads } from '../threads.ts';
import type { Message, Step } from '../types.ts';

interface ChoresTables {
  // What each step kept that it heard, in order.
  chores_heard: { event_id: string; seq: number; thread_id: string; words: string };
}

export interface ChoresScope extends Scope {
  readonly name: 'chores';
  readonly tables: ChoresTables;
  readonly subjects: 'chores.chore' | 'chores.run' | 'chores.heard';
}

export interface ChoresOptions {
  // Gets what each step heard before the step keeps anything, so a test can count, hold or cut it.
  readonly onStep?: (heard: readonly string[]) => Promise<void> | void;
}

const HEARD = z.object({ threadID: z.string(), words: z.string() });

// A small runner whose threads only keep what they hear, for a test of what reaches a thread.
export function buildChores(options: ChoresOptions = {}) {
  const kit = defineFeature<ChoresTables>()({
    name: 'chores',
    subjects: {
      chore: { shortIDPrefix: 'cho', forget: 'plain' },
      run: { shortIDPrefix: 'crn', forget: 'plain' },
      heard: { shortIDPrefix: 'chd', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-chores',
        up: async (db) => {
          await sql`CREATE TABLE chores_heard (
            event_id TEXT PRIMARY KEY, seq INTEGER NOT NULL, thread_id TEXT NOT NULL,
            words TEXT NOT NULL
          ) STRICT`.execute(db);
        },
      },
    ],
    uses: {
      threads: threads.messages.use({}),
      work: threads.runners.use<ChoresScope>({
        slots: 2,
        runStep: (step) => runChoreStep(step),
      }),
    },
  });

  const runChoreStep = async (step: Step<ChoresScope>): Promise<void> => {
    const unread = await step.unread();

    const words = unread.map((message) => describe(message));

    await options.onStep?.(words);

    await step.commit(async (tx) => {
      await tx.take(unread);

      for (const heard of words) {
        await tx.append({
          kind: 'chores.heard',
          subject: tx.newSubject('chores.heard'),
          clear: { threadID: step.thread.id, words: heard },
        });
      }
    });
  };

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'heard',
        version: 1,
        kinds: ['chores.created', 'chores.heard'],
        reset: async (db) => {
          await db.deleteFrom('chores_heard').execute();
        },
        apply: async (db, event) => {
          if (event.kind !== 'chores.heard') {
            return;
          }

          const heard = HEARD.parse(event.clear);

          await db
            .insertInto('chores_heard')
            .values({
              event_id: event.eventID,
              seq: event.seq,
              thread_id: heard.threadID,
              words: heard.words,
            })
            .execute();
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,
    messages: kit.uses.threads,
    work: kit.uses.work,
    readHeard: (tx: ReadTx<ChoresScope>) => readHeard(tx),
  };
}

// As a model would read it: the words of text, and any other message by its type and value.
function describe(message: Message): string {
  return text.is(message)
    ? (message.value?.text ?? 'forgotten')
    : `${message.type} ${JSON.stringify(message.value)}`;
}

// What each thread's steps kept that they heard, by thread, oldest first.
async function readHeard(tx: ReadTx<ChoresScope>): Promise<(readonly string[])[]> {
  const rows = await tx.db.selectFrom('chores_heard').selectAll().orderBy('seq').execute();

  const threadIDs = [...new Set(rows.map((row) => row.thread_id))];

  return threadIDs.map((threadID) =>
    rows.filter((row) => row.thread_id === threadID).map((row) => row.words),
  );
}
