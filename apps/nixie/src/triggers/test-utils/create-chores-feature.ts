import { defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { ReadTx, Scope, SubjectRef, WriteTx } from '@heynixie/kernel';
import { messages, runner, text, waits } from '@heynixie/threads';
import type { Message, Step } from '@heynixie/threads';
import { z } from 'zod';

interface ChoresTables {
  chores_chores: {
    chore_id: string;
    event_id: string;
    starter_id: string | null;
    is_ongoing: 0 | 1;
    state: 'open' | 'ended';
  };
  chores_runs: { run_id: string; chore_id: string; thread_id: string; state: 'running' | 'over' };
}

export interface ChoresScope extends Scope {
  readonly name: 'chores';
  readonly tables: ChoresTables;
  readonly subjects: 'chores.chore' | 'chores.run';
}

// What the chore's work does with what it heard. over ends the run.
export type WorkOnChore = (
  heard: readonly string[],
  step: Step<ChoresScope>,
) => Promise<'over' | 'goes-on'>;

interface ChoreRun {
  readonly type: 'chores.run';
  readonly id: string;
}

const CREATE = z.object({
  name: z.string(),
  brief: z.string(),
  when: field.trigger().optional().describe('What starts it. Leave it out to start it now.'),
  ongoing: z
    .boolean()
    .optional()
    .describe('true for one that remembers and stays. Leave it out for one that starts clean.'),
});

const CHORE = z.object({ choreID: field.id('chores.chore') });
const CHANGE = CHORE.extend({ when: field.trigger() });
const WHY = z.object({ reason: z.string() });

const listed = z.object({
  choreID: field.id('chores.chore'),
  name: z.string(),
  state: z.enum(['open', 'ended']),
  runs: z.int(),
  running: z.int(),
  when: z
    .object({ waitID: field.id('threads.wait'), on: z.string(), shown: z.string().nullable() })
    .nullable(),
});

const LIST = z.array(listed);

const CHANGES = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

const created = z.object({ starterID: z.string().nullable(), isOngoing: z.boolean() });
const words = z.object({ name: z.string(), brief: z.string() });
const began = z.object({ choreID: z.string(), threadID: z.string() });

// A small stand-in for tasks: one that starts clean each time, and one that goes on. What starts
// either is a trigger it never looks into.
export function createChoresFeature(workOnChore: WorkOnChore) {
  const kit = defineFeature<ChoresTables>()({
    name: 'chores',
    subjects: { chore: { shortIDPrefix: 'k' }, run: { shortIDPrefix: 'r' } },
    migrations: [
      {
        name: 'create-chores',
        up: async (db) => {
          await db.schema
            .createTable('chores_chores')
            .addColumn('chore_id', 'text', (column) => column.primaryKey())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .addColumn('starter_id', 'text')
            .addColumn('is_ongoing', 'integer', (column) => column.notNull())
            .addColumn('state', 'text', (column) => column.notNull())
            .execute();

          await db.schema
            .createTable('chores_runs')
            .addColumn('run_id', 'text', (column) => column.primaryKey())
            .addColumn('chore_id', 'text', (column) => column.notNull())
            .addColumn('thread_id', 'text', (column) => column.notNull())
            .addColumn('state', 'text', (column) => column.notNull())
            .execute();
        },
      },
    ],
    uses: {
      threads: messages({}),
      work: runner<ChoresScope>({
        slots: 2,
        woken: (tx, threadID) => writeOngoingRun(tx, threadID),
        step: (step) => runStep(step),
      }),
      waits: waits<ChoresScope>({
        fired: async (tx, fired) => {
          const chore = await readChore(tx, fired.key);

          if (chore?.state !== 'open') {
            return null;
          }

          const running = await countRunning(tx, fired.key);

          if (fired.whileRunning === 'skip' && running > 0) {
            await tx.append({ kind: 'chores.skipped', subject: toChore(fired.key) });

            return null;
          }

          if (chore.is_ongoing === 1) {
            return toThreadID(fired.key);
          }

          if (fired.isLast) {
            await tx.append({ kind: 'chores.ended', subject: toChore(fired.key) });
          }

          return openRun(tx, fired.key, false);
        },
      }),
    },
  });

  // A thread of its own for each run, with the brief as its first words.
  const openRun = async (
    tx: WriteTx<ChoresScope>,
    choreID: string,
    wake: boolean,
  ): Promise<string> => {
    const run = tx.newSubject('chores.run');
    const threadID = `${toThreadID(choreID)}/${run.id}`;

    await openThread(tx, choreID, threadID);
    await beginRun(tx, choreID, threadID, run);
    await deliverBrief(tx, choreID, threadID, wake);

    return threadID;
  };

  const openThread = async (tx: WriteTx<ChoresScope>, choreID: string, threadID: string) => {
    const chore = await readChore(tx, choreID);

    await kit.uses.work.open(tx.wired, {
      id: threadID,
      name: threadID,
      cause: [toChore(choreID)],
      ...(typeof chore?.starter_id === 'string' ? { startedBy: chore.starter_id } : {}),
    });
  };

  const beginRun = async (
    tx: WriteTx<ChoresScope>,
    choreID: string,
    threadID: string,
    run: ChoreRun,
  ) => {
    await kit.uses.work.begin(tx.wired, threadID, { run });
    await tx.append({ kind: 'chores.run-began', subject: run, clear: { choreID, threadID } });
  };

  const deliverBrief = async (
    tx: WriteTx<ChoresScope>,
    choreID: string,
    threadID: string,
    wake: boolean,
  ) => {
    const chore = await readChore(tx, choreID);

    const read = chore === undefined ? null : await tx.readPayload(chore.event_id);

    await kit.uses.threads.deliver(tx.wired, threadID, 'text', {
      key: 'brief',
      value: { text: read?.kind === 'present' ? words.parse(read.payload).brief : '', files: [] },
      copies: [toChore(choreID)],
      wake,
    });
  };

  const writeOngoingRun = (tx: WriteTx<ChoresScope>, threadID: string) =>
    beginRun(tx, threadID.slice('chores/'.length), threadID, tx.newSubject('chores.run'));

  const runStep = async (step: Step<ChoresScope>): Promise<void> => {
    const run = step.thread.run;

    const unread = await step.unread();

    const next = await workOnChore(
      unread.map((message) => describe(message)),
      step,
    );

    await step.commit(async (tx) => {
      await tx.take(unread);

      if (next === 'goes-on' || run === null) {
        return;
      }

      const threadID = step.thread.id;
      const isOngoing = threadID.split('/').length === 2;

      await tx.append({ kind: 'chores.run-over', subject: { type: 'chores.run', id: run.id } });
      await kit.uses.work.finish(tx.wired, threadID, { leave: isOngoing ? 'open' : 'ended' });
    });
  };

  const feature = kit.feature({
    operations: {
      'chores.create': kit.operation({
        description: 'Starts a chore, now or each time something happens.',
        input: CREATE,
        output: CHORE,
        refusal: WHY,
        check: async (input, tx) => {
          const refused =
            input.when === undefined
              ? null
              : await kit.uses.waits.check(tx.wired, {
                  key: 'new',
                  when: input.when,
                  cause: tx.action.cause,
                });

          return refused === null
            ? undefined
            : { kind: 'invalid', path: ['when', refused.path], message: refused.reason };
        },
        impact: () => CHANGES,
        describe: (input) => ({ sentence: `Start ${input.name}`, fields: [] }),
        apply: async (tx, input) => {
          const chore = tx.newSubject('chores.chore');
          const isOngoing = input.ongoing === true;

          await tx.append({
            kind: 'chores.created',
            subject: chore,
            clear: {
              starterID:
                tx.action.cause.findLast((one) => one.type === 'threads.thread')?.id ?? null,
              isOngoing,
            },
            payload: { name: input.name, brief: input.brief },
          });

          if (isOngoing) {
            await openThread(tx, chore.id, toThreadID(chore.id));
            await deliverBrief(tx, chore.id, toThreadID(chore.id), input.when === undefined);
          } else if (input.when === undefined) {
            await openRun(tx, chore.id, true);
          }

          if (input.when !== undefined) {
            const set = await kit.uses.waits.set(tx.wired, {
              key: chore.id,
              when: input.when,
              cause: tx.action.cause,
            });

            if (set.kind === 'refused') {
              return refuse({ reason: set.reason });
            }
          }

          return done({ choreID: chore.id });
        },
      }),
      'chores.change': kit.operation({
        description: 'Changes what starts a chore.',
        input: CHANGE,
        output: CHORE,
        refusal: WHY,
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Change a chore', fields: [] }),
        apply: async (tx, input) => {
          const set = await kit.uses.waits.set(tx.wired, {
            key: input.choreID,
            when: input.when,
            cause: tx.action.cause,
          });

          return set.kind === 'refused'
            ? refuse({ reason: set.reason })
            : done({ choreID: input.choreID });
        },
      }),
      'chores.stop': kit.operation({
        description: 'Ends a chore, and whatever it does now.',
        input: CHORE,
        output: CHORE,
        impact: () => CHANGES,
        describe: () => ({ sentence: 'End a chore', fields: [] }),
        apply: async (tx, input) => {
          await kit.uses.waits.stop(tx.wired, input.choreID);
          await tx.append({ kind: 'chores.ended', subject: toChore(input.choreID) });

          return done({ choreID: input.choreID });
        },
      }),
      'chores.list': kit.operation({
        description: 'Lists the chores, and what each waits for.',
        input: z.object({}),
        output: LIST,
        impact: () => ({ ...CHANGES, changesData: false }),
        describe: () => ({ sentence: 'List the chores', fields: [] }),
        apply: async (tx) => {
          const chores = await tx.db
            .selectFrom('chores_chores')
            .selectAll()
            .orderBy('chore_id')
            .execute();

          const shown: z.input<typeof LIST> = [];

          for (const chore of chores) {
            const read = await tx.readPayload(chore.event_id);
            const runs = await readRuns(tx, chore.chore_id);
            const wait = await kit.uses.waits.read(tx.wired, chore.chore_id);

            shown.push({
              choreID: chore.chore_id,
              name: read.kind === 'present' ? words.parse(read.payload).name : '',
              state: chore.state,
              runs: runs.length,
              running: runs.filter((run) => run.state === 'running').length,
              when: wait,
            });
          }

          return done(LIST.parse(shown));
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'chores',
        version: '1',
        kinds: ['chores.created', 'chores.ended', 'chores.run-began', 'chores.run-over'],
        reset: async (db) => {
          await db.deleteFrom('chores_chores').execute();
          await db.deleteFrom('chores_runs').execute();
        },
        apply: async (db, event) => {
          const id = event.subject.id;

          if (event.kind === 'chores.created') {
            const clear = created.parse(event.clear);

            await db
              .insertInto('chores_chores')
              .values({
                chore_id: id,
                event_id: event.eventID,
                starter_id: clear.starterID,
                is_ongoing: clear.isOngoing ? 1 : 0,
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
            const clear = began.parse(event.clear);

            await db
              .insertInto('chores_runs')
              .values({
                run_id: id,
                chore_id: clear.choreID,
                thread_id: clear.threadID,
                state: 'running',
              })
              .execute();
          } else {
            await db
              .updateTable('chores_runs')
              .set({ state: 'over' })
              .where('run_id', '=', id)
              .execute();
          }
        },
        forget: async () => {},
      }),
    ],
  });

  return { feature };
}

function readChore(tx: Pick<ReadTx<ChoresScope>, 'db'>, choreID: string) {
  return tx.db
    .selectFrom('chores_chores')
    .selectAll()
    .where('chore_id', '=', choreID)
    .executeTakeFirst();
}

async function countRunning(tx: Pick<ReadTx<ChoresScope>, 'db'>, choreID: string) {
  const runs = await readRuns(tx, choreID);

  return runs.filter((run) => run.state === 'running').length;
}

function readRuns(tx: Pick<ReadTx<ChoresScope>, 'db'>, choreID: string) {
  return tx.db.selectFrom('chores_runs').selectAll().where('chore_id', '=', choreID).execute();
}

function toChore(choreID: string) {
  return { type: 'chores.chore', id: choreID } as const satisfies SubjectRef;
}

function toThreadID(choreID: string): string {
  return `chores/${choreID}`;
}

// As a model would read it, less the fences.
export function describe(message: Message): string {
  return text.is(message)
    ? (message.value?.text ?? 'forgotten')
    : `${message.type} ${JSON.stringify(message.value)}`;
}
