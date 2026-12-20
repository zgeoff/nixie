import { existsSync } from 'node:fs';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import type { ReadTransaction, Store } from '@heynixie/storage';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createNixieInstallation } from '../../start/install-nixie-host.ts';
import { openNixieHost } from '../../start/open-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';

interface ReminderLine {
  readonly text: string;
  readonly state: string;
  readonly attempts: number;
  readonly settledAtMs: number | null;
}

export interface TimerLine {
  readonly key: string;
  readonly state: string;
  readonly attempts: number;
}

interface JobLine {
  readonly name: string | null;
  readonly state: string;
  readonly fires: number;
}

// What a test reads back: the conversation's texts, each reminder, each timer and each job.
export interface ReminderHostState {
  readonly texts: readonly (string | null)[];
  readonly reminders: readonly ReminderLine[];
  readonly timers: readonly TimerLine[];
  readonly jobs: readonly JobLine[];
}

// Runs inside each write that leaves a timer of the named feature fired, after its writes and before
// its commit, with the timers as that write sees them, as a fault point a crash test arms.
export type AfterTimerFired = (timers: readonly TimerLine[]) => void;

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 23);

// The standard distribution's host, as nixie install and nixie start build it, on a SQLite file with
// the given clock and no model. A test kills the process and starts it again on the same file.
export async function startReminderHost(
  dataPath: string,
  clock: Clock,
  afterTimerFired: AfterTimerFired | null,
  faultingFeature: 'reminders' | 'tasks' = 'reminders',
) {
  const isNew = !existsSync(dataPath);

  const opened = await openSqliteStore(dataPath, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  let armed = false;

  const store = armFaultPoint(opened.store, () => armed, {
    feature: faultingFeature,
    afterTimerFired,
  });

  const keyRing = openLocalKeyRing(ROOT_KEY);
  const parts = { zone: 'UTC', clock, ids: systemIDs };

  if (isNew) {
    const created = await createNixieInstallation(
      { ...store, close: () => Promise.resolve() },
      keyRing,
      parts,
      () => [],
    );

    invariant(
      created.kind === 'created',
      `the store was not installed: ${JSON.stringify(created)}`,
    );
  }

  const started = await openNixieHost(store, { keyRing }, parts, parts);

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  armed = true;

  const you = started.nixie.you;

  return {
    stop: started.nixie.stop,
    setReminder: async (text: string, dueAtMs: number) => {
      const result = await you.act('reminders.set', { text, dueAtMs });

      invariant(result.kind === 'done', `the reminder was not set: ${JSON.stringify(result)}`);
    },
    scheduleJob: async (name: string, dueAtMs: number) => {
      const result = await you.act('tasks.schedule', {
        name,
        brief: 'Check the gutters, and say what you find.',
        at: new Date(dueAtMs).toISOString(),
      });

      invariant(result.kind === 'done', `the job was not scheduled: ${JSON.stringify(result)}`);
    },

    // Schedules a job that repeats on each fifth minute.
    scheduleRepeatingJob: async (name: string) => {
      const result = await you.act('tasks.schedule', {
        name,
        brief: 'Check the gutters, and say what you find.',
        schedule: {
          repeat: { frequency: 'minutely', interval: 5, starts: '2026-01-01' },
          zone: 'UTC',
          catchUp: 'once',
        },
      });

      invariant(result.kind === 'done', `the job was not scheduled: ${JSON.stringify(result)}`);
    },
    countRuns: () =>
      opened.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'tasks.run-opened')
          .execute();

        return rows.length;
      }),
    readState: async (): Promise<ReminderHostState> => {
      const read = await you.act('conversation.read', {});
      const listed = await you.act('reminders.list', { include: 'all' });
      const jobs = await you.act('tasks.jobs', { include: 'all' });

      invariant(read.kind === 'done', `the conversation read ended ${read.kind}`);
      invariant(listed.kind === 'done', `the reminder list ended ${listed.kind}`);
      invariant(jobs.kind === 'done', `the job list ended ${jobs.kind}`);

      return {
        texts: read.value.map((message) => (message.state === 'present' ? message.text : null)),
        reminders: listed.value.map((reminder) => ({
          text: reminder.text,
          state: reminder.state,
          attempts: reminder.attempts,
          settledAtMs: reminder.settledAtMs,
        })),
        timers: await readTimers(opened.store),
        jobs: jobs.value.jobs.map((job) => ({
          name: job.name,
          state: job.state,
          fires: job.fires,
        })),
      };
    },
  };
}

interface Fault {
  readonly feature: string;
  readonly afterTimerFired: AfterTimerFired | null;
}

function armFaultPoint(store: Store, readArmed: () => boolean, fault: Fault): Store {
  return {
    ...store,
    withWriteTransaction: (work) =>
      store.withWriteTransaction(async (tx) => {
        const result = await work(tx);

        if (fault.afterTimerFired !== null && readArmed()) {
          const timers = await readTimerRows(tx);

          if (
            timers.some(
              (timer) => timer.key.startsWith(`${fault.feature}/`) && timer.state !== 'pending',
            )
          ) {
            fault.afterTimerFired(timers);
          }
        }

        return result;
      }),
  };
}

interface TimerTables {
  readonly timers_timers: {
    readonly key: string;
    readonly state: string;
    readonly attempts: number;
  };
}

// Reads the timers service's own rows, so a test sees each timer's state and attempts apart from
// its receiver.
const TIMERS_VIEW = buildOwner<TimerTables>('timers', []);

async function readTimerRows(tx: ReadTransaction): Promise<TimerLine[]> {
  const rows = await TIMERS_VIEW.toTables(tx)
    .selectFrom('timers_timers')
    .select(['key', 'state', 'attempts'])
    .orderBy('key')
    .execute();

  return rows.map((row) => ({ key: row.key, state: row.state, attempts: row.attempts }));
}

function readTimers(store: Store): Promise<TimerLine[]> {
  return store.withReadTransaction((tx) => readTimerRows(tx));
}
