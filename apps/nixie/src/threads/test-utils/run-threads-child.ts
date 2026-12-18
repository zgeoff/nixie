// The heavy test runs this as nixie's process: two runners on one store, the assistant's kind and the
// coding agent's. It tells one thread what to do, says where it stops for a kill, and prints what was
// kept once nothing is left to do.
import { appendFileSync, existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { allowAll, startHostPlan } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { buildCrew, buildDesk, buildYard } from '@heynixie/threads/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';

const [dataPath = '', effectsPath = '', operation = '', holdAt = ''] = process.argv.slice(2);
const isCrew = operation.startsWith('crew.');

// Prints the moment and waits there for the kill.
function at(moment: string): Promise<void> {
  if (moment !== holdAt) {
    return Promise.resolve();
  }

  console.log(`at ${moment}`);

  return new Promise(() => {});
}

async function reach<T>(line: string, value: T, moment: string): Promise<T> {
  appendFileSync(effectsPath, `${line}\n`);

  await at(moment);

  return value;
}

const input = operation === 'yard.dig' ? { bed: 'north' } : { page: 'peas' };

const desk = buildDesk({
  at,
  model: (transcript) => {
    const isAsked = transcript.at(-1) === 'heard: go';

    return Promise.resolve({
      text: isAsked ? '' : 'ok',
      calls: isAsked ? [{ id: 'call-1', operation, input }] : [],
    });
  },
});

const crew = buildCrew(
  {
    spawn: (_brief, key) => reach(`spawn ${key}`, 'session-1', 'in-attempt'),
    note: () => Promise.resolve(),
    end: () => Promise.resolve(),
  },
  at,
);

const yard = buildYard({
  dig: () => reach('dig', 'dug', 'in-prepare'),
  fetch: () => reach('fetch', 'a page', 'in-attempt'),
});

const isInstall = !existsSync(dataPath);

const opened = await openSqliteStore(dataPath, {
  onCommitHookError: (error) => {
    console.error(error);
  },
});

invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

// Time runs fast, so a send's 30 s wait before it tries again passes in the test's limit.
const speed = 20;
const startMs = systemClock.now();
const store = opened.store;

const clock: Clock = {
  now: () => Math.round(startMs + (systemClock.now() - startMs) * speed),
  sleep: (durationMs, signal) => systemClock.sleep(durationMs / speed, signal),
};

const actor: { id: string } = { id: '' };

const service = threads({
  get actorID() {
    return actor.id;
  },
  userID: 'user',
  operationsFor: (kind) =>
    kind === 'crew' ? ['crew.spawn', 'crew.note', 'crew.end'] : ['yard.dig', 'yard.fetch'],
  exchange: { limit: 20, tells: 'home' },
});

const started = await startHostPlan(
  {
    store,
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 11)),
    clock,
    ids: {
      uuid: () => crypto.randomUUID(),
      bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
    },
    features: [desk.feature, crew.feature, yard],
    services: [service],
    policy: allowAll,
    policyTimeoutMs: 5000,
    actors: [{ role: 'assistant', label: 'Assistant' }],
    outbox: { get: () => service.outbox },
    coreSubjects: [],
    bind: (host) => {
      actor.id = host.actors.get('assistant')?.id ?? '';
    },
  },
  { mode: isInstall ? 'install' : 'start' },
);

invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

const host = started.host;
const threadID = isCrew ? 'job' : 'home';

if (isInstall) {
  await host.writePorts(async (wired) => {
    await desk.work.open(wired, { id: 'home', name: 'Home', cause: [] });
    await crew.work.open(wired, { id: 'job', name: 'Job', cause: [], startedBy: 'home' });

    await desk.threads.deliver(wired, threadID, 'text', {
      key: 'go',
      value: { text: 'go', files: [] },
      copies: [],
      wake: true,
    });
  });
}

interface SettledTables {
  readonly kernel_notices: { readonly state: string };
  readonly kernel_actions: { readonly state: string };
  readonly kernel_sends: { readonly state: string };
  readonly threads_threads: { readonly is_stepping: number };
  readonly threads_messages: { readonly state: string };
  readonly desk_records: { readonly seq: number; readonly body: string };
  readonly crew_sessions: { readonly session: string };
}

const owner = buildOwner<SettledTables>('kernel', []);

function readState() {
  return store.withReadTransaction(async (tx) => {
    const db = owner.toTables(tx);

    const notices = await db
      .selectFrom('kernel_notices')
      .select('state')
      .where('state', '=', 'pending')
      .execute();

    const sends = await db
      .selectFrom('kernel_sends')
      .select('state')
      .where('state', 'in', ['queued', 'attempting'])
      .execute();

    const steps = await db
      .selectFrom('threads_threads')
      .select('is_stepping')
      .where('is_stepping', '=', 1)
      .execute();

    const messages = await db.selectFrom('threads_messages').select('state').execute();
    const records = await db.selectFrom('desk_records').selectAll().orderBy('seq').execute();
    const sessions = await db.selectFrom('crew_sessions').select('session').execute();

    const isBusy =
      notices.length + sends.length + steps.length > 0 ||
      messages.some((message) => message.state === 'unread' || message.state === 'held');

    return {
      isBusy,
      kept: {
        transcript: records.map((record) => record.body),
        sessions: sessions.map((row) => row.session),
      },
    };
  });
}

let state = await readState();

while (state.isBusy) {
  await clock.sleep(20 * speed, new AbortController().signal);

  state = await readState();
}

await host.stop();

console.log(`kept ${JSON.stringify(state.kept)}`);
