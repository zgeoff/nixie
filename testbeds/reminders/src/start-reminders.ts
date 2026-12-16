import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conversation } from '@heynixie/conversation';
import type { ConversationMessage, Receive } from '@heynixie/conversation';
import { install, start } from '@heynixie/core';
import type { Actor, EventEnvelope, Store } from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { reminders } from '@heynixie/reminders';
import type { Deliver, DueHandler, ReminderView, SetReminderInput } from '@heynixie/reminders';
import { scheduling, timers } from '@heynixie/scheduling';
import { openSqliteStore } from '@heynixie/store-sqlite';

type ReceiverMode = 'accept' | 'wait' | 'throw-after-write' | 'throw-after-handler';

interface SetReminder {
  readonly reminderID: string;
  readonly occurrenceID: string;
}

const GRANTS = [
  'conversation.post',
  'conversation.read',
  'reminders.set',
  'reminders.list',
  'reminders.reschedule',
  'reminders.cancel',
  'reminders.forget',
] as const;

interface Receiver {
  mode: ReceiverMode;
  readonly offered: string[];
}

// Reminders, wired as the distribution wires them, beside real conversation and scheduling, on a
// SQLite file in a fresh temp folder. The receiver mode lets a test make conversation wait, throw
// after it writes, or make the timer's handler throw after reminders wrote.
export async function startReminders(clock: ManualClock) {
  const folder = mkdtempSync(join(tmpdir(), 'reminders-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const receiver: Receiver = { mode: 'accept', offered: [] };
  const plan = { dataPath, keyRing, clock, receiver };
  const actors = installReminders(plan);

  let running = await openRunning(plan);

  const owner = () => running.client(actors.owner, GRANTS);
  const assistant = () => running.client(actors.assistant, GRANTS);

  return {
    receiver,
    ownerID: actors.owner.actorID,
    owner,
    assistant,
    setReminder: async (input: SetReminderInput): Promise<SetReminder> => {
      const result = await owner().call('reminders.set', input);

      if (result.kind !== 'done' || result.value.kind !== 'set') {
        throw new Error(`reminders.set ended ${JSON.stringify(result)}`);
      }

      return { reminderID: result.value.reminderID, occurrenceID: result.value.occurrenceID };
    },
    readReminders: async (include: 'upcoming' | 'all'): Promise<readonly ReminderView[]> => {
      const result = await owner().call('reminders.list', { include });

      if (result.kind !== 'done') {
        throw new Error(`reminders.list ended ${JSON.stringify(result)}`);
      }

      return result.value;
    },
    readMessages: async (): Promise<readonly ConversationMessage[]> => {
      const result = await owner().call('conversation.read', {});

      if (result.kind !== 'done') {
        throw new Error(`conversation.read ended ${JSON.stringify(result)}`);
      }

      return result.value;
    },

    // Moves the clock one millisecond, so the timer worker runs a pass, and waits for the pass.
    runWorkers: async () => {
      await running.idle();

      clock.advance(1);

      await running.idle();
    },
    readHistory: (): readonly EventEnvelope[] => running.history({ limit: 1000 }),
    restart: async () => {
      await running.stop();

      running = await openRunning(plan);
    },

    // Stops, marks every projection stale, and starts, so start rebuilds each one from the log.
    rebuild: async () => {
      await running.stop();

      const store = openStore(dataPath);

      seedStaleProjections(store);

      store.close();

      running = await openRunning(plan);
    },

    // Stops the host and returns the database and write-ahead log bytes as text, for an erasure check.
    readStoreText: async (): Promise<string> => {
      await running.stop();

      const paths = [dataPath, `${dataPath}-wal`].filter((path) => existsSync(path));

      return paths.map((path) => readFileSync(path).toString('latin1')).join('');
    },
    stop: async () => {
      await running.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

interface ReminderPlan {
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly clock: ManualClock;
  readonly receiver: Receiver;
}

function installReminders(plan: ReminderPlan): { owner: Actor; assistant: Actor } {
  const store = openStore(plan.dataPath);

  const installed = install(
    { store, keyRing: plan.keyRing, clock: plan.clock, features: createFeatures(plan.receiver) },
    [{ role: 'owner' }, { role: 'assistant' }],
  );

  store.close();

  if (installed.kind !== 'installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const [owner, assistant] = installed.actors;

  if (owner === undefined || assistant === undefined) {
    throw new Error('install made too few actors');
  }

  return { owner, assistant };
}

function openStore(dataPath: string): Store {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`store at ${dataPath} did not open: ${opened.kind}`);
  }

  return opened.store;
}

function createFeatures(receiver: Receiver) {
  const inbox = conversation();

  const reminding = reminders({
    timers,
    deliver: wrapReceive(inbox.receiveFrom('reminders'), receiver),
  });

  const handler = wrapDueHandler(reminding.onDue, receiver);

  return [inbox, reminding, scheduling({ handlers: { reminders: handler }, everyMs: 1 })] as const;
}

function wrapReceive(receive: Receive, receiver: Receiver): Deliver {
  return (tx, item) => {
    receiver.offered.push(item.key);

    if (receiver.mode === 'wait') {
      return { kind: 'wait', reason: 'do not disturb' };
    }

    const received = receive(tx, item);

    if (receiver.mode === 'throw-after-write') {
      throw new Error('inbox crashed after writing');
    }

    return received;
  };
}

function wrapDueHandler(handler: DueHandler, receiver: Receiver): DueHandler {
  return (tx, due) => {
    const result = handler(tx, due);

    if (receiver.mode === 'throw-after-handler') {
      throw new Error('timer handler crashed after reminders wrote');
    }

    return result;
  };
}

async function openRunning(plan: ReminderPlan) {
  const started = await start(async (scope) => ({
    store: await scope.open('store', () => openStore(plan.dataPath)),
    keyRing: plan.keyRing,
    clock: plan.clock,
    features: createFeatures(plan.receiver),
    policy: Object.fromEntries(GRANTS.map((name) => [name, allowCall])),
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return started;
}

function allowCall() {
  return { kind: 'allow' } as const;
}
