import { defineFeature, done, field, invalid, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx, Scope, SubjectRef, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { text } from '../messages/own-types.ts';
import { threads } from '../threads.ts';
import type { BrokenWait, Fired, Message, Step } from '../types.ts';

interface ChoresTables {
  chores_chores: {
    chore_id: string;
    event_id: string;
    is_ongoing: 0 | 1;
    state: 'open' | 'ended';
  };
  chores_runs: { run_id: string; chore_id: string; thread_id: string; state: 'running' | 'over' };

  // What each step kept that it heard, in order.
  chores_heard: { event_id: string; seq: number; thread_id: string; words: string };
}

export interface ChoresScope extends Scope {
  readonly name: 'chores';
  readonly tables: ChoresTables;
  readonly subjects: 'chores.chore' | 'chores.run' | 'chores.heard';
}

export interface ChoresOptions {
  // What a run does with what it heard: over finishes the run, goes-on keeps it working.
  readonly workOn: (heard: readonly string[]) => 'over' | 'goes-on';

  // Runs before a step keeps anything, so a test can hold or cut the step there.
  readonly beforeWork?: () => Promise<void>;
  readonly onBroken?: (broken: BrokenWait) => void;

  // Runs in the firing's commit, after the chore picked its thread, so a test can cut the commit or
  // change the wait there.
  readonly onPicked?: (tx: WriteTx<ChoresScope>, fired: Fired) => Promise<void>;

  // Whether a chore lets a firing go by, as one does while it is paused.
  readonly isPaused?: () => boolean;

  // Who may stop a chore besides the user.
  readonly mayStop?: (by: Pick<ActionOrigin, 'actor' | 'cause'>) => boolean;
}

interface ChoreRun {
  readonly type: 'chores.run';
  readonly id: string;
}

const WHEN = field.trigger();

const CREATE = z.object({
  brief: z.string(),
  when: WHEN,
  ongoing: z.boolean().optional(),
  actions: z.array(z.string()).optional(),
  windowMs: z.int().optional(),
  untilMs: z.int().optional(),
});

const CHORE = z.object({ choreID: z.string() });
const FORGOTTEN = z.object({ erasedEvents: z.int() });
const WHY = z.object({ reason: z.string() });
const CREATED = z.object({ isOngoing: z.boolean() });
const BEGAN = z.object({ choreID: z.string(), threadID: z.string() });
const HEARD = z.object({ threadID: z.string(), words: z.string() });
const BRIEF = z.object({ brief: z.string() });
const IMPACT = { changesData: true, undoable: true, destinations: [], widensAccess: false };

// A small waiter, as tasks will be: a chore starts a clean one-off thread for each firing, or wakes
// its one ongoing thread. It never looks into what it waits for.
export function buildChores(options: ChoresOptions) {
  const mayStop = options.mayStop;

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
          await sql`CREATE TABLE chores_chores (
            chore_id TEXT PRIMARY KEY, event_id TEXT NOT NULL, is_ongoing INTEGER NOT NULL,
            state TEXT NOT NULL
          ) STRICT`.execute(db);

          await sql`CREATE TABLE chores_runs (
            run_id TEXT PRIMARY KEY, chore_id TEXT NOT NULL, thread_id TEXT NOT NULL,
            state TEXT NOT NULL
          ) STRICT`.execute(db);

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
        onWoken: (tx, threadID) => writeOngoingRun(tx, threadID),
        runStep: (step) => runChoreStep(step),
      }),
      waits: threads.triggers.use<ChoresScope>({
        onFired: async (tx, fired) => {
          const chore = await readChore(tx, fired.key);

          if (chore?.state !== 'open' || options.isPaused?.() === true) {
            return null;
          }

          const isRunning = (await countRunning(tx, fired.key)) > 0;

          if (fired.whileRunning === 'skip' && isRunning) {
            return null;
          }

          // Kept only when the thread takes the firing, which a test reads from the log.
          await tx.append({ kind: 'chores.picked', subject: toChore(fired.key) });

          if (fired.whileRunning === 'wait' && isRunning) {
            return { kind: 'busy' };
          }

          const threadID =
            chore.is_ongoing === 1 ? toThreadID(fired.key) : await writeOneOff(tx, fired.key);

          if (fired.isLast) {
            await tx.append({ kind: 'chores.ended', subject: toChore(fired.key) });
          }

          await options.onPicked?.(tx, fired);

          return threadID;
        },
        ...(mayStop === undefined
          ? {}
          : { mayStop: (_tx, _wait, by) => Promise.resolve(mayStop(by)) }),
        onWaitBroken: (_tx, broken) => {
          options.onBroken?.(broken);

          return Promise.resolve();
        },
      }),
    },
  });

  const writeOneOff = async (tx: WriteTx<ChoresScope>, choreID: string): Promise<string> => {
    const run = tx.newSubject('chores.run');
    const threadID = `${toThreadID(choreID)}/${run.id}`;

    await kit.uses.work.open(tx.wired, { id: threadID, cause: [toChore(choreID)] });

    await writeRunBegan(tx, choreID, threadID, run);
    await writeBrief(tx, choreID, threadID);

    return threadID;
  };

  const writeRunBegan = async (
    tx: WriteTx<ChoresScope>,
    choreID: string,
    threadID: string,
    run: ChoreRun,
  ) => {
    await kit.uses.work.begin(tx.wired, threadID, { run });
    await tx.append({ kind: 'chores.run-began', subject: run, clear: { choreID, threadID } });
  };

  const writeBrief = async (tx: WriteTx<ChoresScope>, choreID: string, threadID: string) => {
    const chore = await readChore(tx, choreID);

    const read = chore === undefined ? null : await tx.readPayload(chore.event_id);

    await kit.uses.threads.deliver(tx.wired, threadID, 'text', {
      key: 'brief',
      value: { text: read?.kind === 'present' ? BRIEF.parse(read.payload).brief : '' },

      wake: false,
    });
  };

  const writeOngoingRun = (tx: WriteTx<ChoresScope>, threadID: string) =>
    writeRunBegan(tx, toChoreID(threadID), threadID, tx.newSubject('chores.run'));

  const runChoreStep = async (step: Step<ChoresScope>): Promise<void> => {
    const run = step.thread.run;

    const unread = await step.unread();

    const words = unread.map((message) => describe(message));

    await options.beforeWork?.();

    const next = options.workOn(words);

    await step.commit(async (tx) => {
      await tx.take(unread);

      for (const heard of words) {
        await tx.append({
          kind: 'chores.heard',
          subject: tx.newSubject('chores.heard'),
          clear: { threadID: step.thread.id, words: heard },
        });
      }

      if (next === 'goes-on' || run === null) {
        return;
      }

      const isOngoing = step.thread.id === toThreadID(toChoreID(step.thread.id));

      await tx.append({ kind: 'chores.run-over', subject: { type: 'chores.run', id: run.id } });

      await kit.uses.work.finish(tx.wired, step.thread.id, {
        leave: isOngoing ? 'open' : 'ended',
      });
    });
  };

  const feature = kit.feature({
    operations: {
      'chores.create': kit.operation({
        description: 'Starts a chore each time something happens.',
        input: CREATE,
        output: CHORE,
        refusal: WHY,
        check: async (input, tx) => {
          const refused = await kit.uses.waits.check(tx.wired, {
            key: 'new',
            when: input.when,
            cause: tx.action.cause,
            ...(input.actions === undefined ? {} : { operations: input.actions }),
            ...(input.windowMs === undefined ? {} : { windowMs: input.windowMs }),
            ...(input.untilMs === undefined ? {} : { untilMs: input.untilMs }),
          });

          return refused === null
            ? undefined
            : invalid(toRefusedPath(refused.path), refused.reason);
        },
        impact: () => IMPACT,
        describe: () => ({ sentence: 'Start a chore', fields: [] }),
        apply: async (tx, input) => {
          const chore = tx.newSubject('chores.chore');
          const isOngoing = input.ongoing === true;

          await tx.append({
            kind: 'chores.created',
            subject: chore,
            clear: { isOngoing },

            payload: { brief: input.brief },
          });

          if (isOngoing) {
            await kit.uses.work.open(tx.wired, {
              id: toThreadID(chore.id),
              cause: [chore],
            });

            await writeBrief(tx, chore.id, toThreadID(chore.id));
          }

          const set = await kit.uses.waits.set(tx.wired, {
            key: chore.id,
            when: input.when,
            cause: tx.action.cause,
            onlyUses: tx.action.onlyUses,
            subjects: [chore],
            ...(input.actions === undefined ? {} : { operations: input.actions }),
            ...(input.windowMs === undefined ? {} : { windowMs: input.windowMs }),
            ...(input.untilMs === undefined ? {} : { untilMs: input.untilMs }),
          });

          return set.kind === 'refused'
            ? refuse({ reason: set.reason })
            : done({ choreID: chore.id });
        },
      }),
      'chores.change': kit.operation({
        description: 'Changes what starts a chore.',
        input: CHORE.extend({ when: WHEN }),
        output: CHORE,
        refusal: WHY,
        impact: () => IMPACT,
        describe: () => ({ sentence: 'Change a chore', fields: [] }),
        apply: async (tx, input) => {
          const set = await kit.uses.waits.set(tx.wired, {
            key: input.choreID,
            when: input.when,
            cause: tx.action.cause,
            subjects: [toChore(input.choreID)],
          });

          return set.kind === 'refused'
            ? refuse({ reason: set.reason })
            : done({ choreID: input.choreID });
        },
      }),
      'chores.stop': kit.operation({
        description: 'Ends a chore.',
        input: CHORE,
        output: CHORE,
        impact: () => IMPACT,
        describe: () => ({ sentence: 'End a chore', fields: [] }),
        apply: async (tx, input) => {
          await kit.uses.waits.stop(tx.wired, input.choreID);
          await tx.append({ kind: 'chores.ended', subject: toChore(input.choreID) });

          return done({ choreID: input.choreID });
        },
      }),
      'chores.forget': kit.operation({
        description: 'Forgets a chore.',
        input: CHORE,
        output: FORGOTTEN,
        impact: () => IMPACT,
        describe: () => ({ sentence: 'Forget a chore', fields: [] }),
        apply: async (tx, input) => {
          const forgotten = await tx.forget(toChore(input.choreID));

          return done(forgotten);
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'chores',
        version: 1,
        kinds: [
          'chores.created',
          'chores.ended',
          'chores.run-began',
          'chores.run-over',
          'chores.heard',
          'chores.picked',
        ],
        reset: async (db) => {
          await db.deleteFrom('chores_chores').execute();
          await db.deleteFrom('chores_runs').execute();
          await db.deleteFrom('chores_heard').execute();
        },
        apply: async (db, event) => {
          const id = event.subject.id;

          if (event.kind === 'chores.created') {
            await db
              .insertInto('chores_chores')
              .values({
                chore_id: id,
                event_id: event.eventID,
                is_ongoing: CREATED.parse(event.clear).isOngoing ? 1 : 0,
                state: 'open',
              })
              .execute();
          } else if (event.kind === 'chores.ended') {
            await db
              .updateTable('chores_chores')
              .set({ state: 'ended' })
              .where('chore_id', '=', id)
              .execute();
          } else if (event.kind === 'chores.run-began') {
            const began = BEGAN.parse(event.clear);

            await db
              .insertInto('chores_runs')
              .values({
                run_id: id,
                chore_id: began.choreID,
                thread_id: began.threadID,
                state: 'running',
              })
              .execute();
          } else if (event.kind === 'chores.run-over') {
            await db
              .updateTable('chores_runs')
              .set({ state: 'over' })
              .where('run_id', '=', id)
              .execute();
          } else if (event.kind === 'chores.heard') {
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
          }
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,
    messages: kit.uses.threads,
    waits: kit.uses.waits,
    work: kit.uses.work,
    readChores: (tx: ReadTx<ChoresScope>) => readChores(tx),
    readHeard: (tx: ReadTx<ChoresScope>) => readHeard(tx),
  };
}

function readChore(tx: Pick<ReadTx<ChoresScope>, 'db'>, choreID: string) {
  return tx.db
    .selectFrom('chores_chores')
    .selectAll()
    .where('chore_id', '=', choreID)
    .executeTakeFirst();
}

async function countRunning(tx: Pick<ReadTx<ChoresScope>, 'db'>, choreID: string) {
  const runs = await tx.db
    .selectFrom('chores_runs')
    .select('run_id')
    .where('chore_id', '=', choreID)
    .where('state', '=', 'running')
    .execute();

  return runs.length;
}

function toChore(choreID: string) {
  return { type: 'chores.chore', id: choreID } as const satisfies SubjectRef;
}

function toThreadID(choreID: string): string {
  return `chores/${choreID}`;
}

function toChoreID(threadID: string): string {
  return threadID.split('/')[1] ?? '';
}

// As a model would read it: the words of text, and any other message by its type and value.
function describe(message: Message): string {
  return text.is(message)
    ? (message.value?.text ?? 'forgotten')
    : `${message.type} ${JSON.stringify(message.value)}`;
}

// A refused when names its field inside when, and a refused window or end names its own field.
function toRefusedPath(path: 'on' | 'match' | 'windowMs' | 'untilMs'): string[] {
  return path === 'on' || path === 'match' ? ['when', path] : [path];
}

export interface ChoreListing {
  readonly choreID: string;
  readonly state: 'open' | 'ended';
  readonly runs: number;
  readonly running: number;
}

async function readChores(tx: ReadTx<ChoresScope>): Promise<ChoreListing[]> {
  const chores = await tx.db.selectFrom('chores_chores').selectAll().orderBy('chore_id').execute();
  const runs = await tx.db.selectFrom('chores_runs').selectAll().execute();

  return chores.map((chore) => {
    const own = runs.filter((run) => run.chore_id === chore.chore_id);

    return {
      choreID: chore.chore_id,
      state: chore.state,
      runs: own.length,
      running: own.filter((run) => run.state === 'running').length,
    };
  });
}

// What each thread's steps kept that they heard, by thread, oldest first.
async function readHeard(tx: ReadTx<ChoresScope>): Promise<(readonly string[])[]> {
  const rows = await tx.db.selectFrom('chores_heard').selectAll().orderBy('seq').execute();

  const threadIDs = [...new Set(rows.map((row) => row.thread_id))];

  return threadIDs.map((threadID) =>
    rows.filter((row) => row.thread_id === threadID).map((row) => row.words),
  );
}
