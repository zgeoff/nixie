// The heavy test runs this as nixie's process: three runners on one store, the assistant's kind, the
// coding agent's, and one that acts before it keeps anything. It tells one thread what to do, says
// where it stops for a kill, and prints what was kept once nothing is left to do.
import { appendFileSync, existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { createInstallation } from '@heynixie/kernel';
import type { Clock, Policy, Ruling } from '@heynixie/kernel';
import { buildTestPlan, startInstalledHost } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { buildBench, buildCrew, buildDesk, buildYard } from '@heynixie/threads/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';

const [dataPath = '', effectsPath = '', operation = '', holdAt = ''] = process.argv.slice(2);
const isCrew = operation.startsWith('crew.');
const isBench = operation === 'bench';
const checkMs = 20;

// Prints the moment and waits there for the kill. after-heard waits first for a late result that
// the step will hear by repeating its call, then stops once it has.
async function at(moment: string): Promise<void> {
  if (holdAt === 'after-heard' && moment === 'before-act') {
    await waitForHeld();
  }

  const isHeld = moment === holdAt || (holdAt === 'after-heard' && moment === 'after-act');

  if (!isHeld) {
    return;
  }

  console.log(`at ${holdAt}`);

  await new Promise(() => {});
}

async function reach<T>(line: string, value: T, moment: string): Promise<T> {
  appendFileSync(effectsPath, `${line}\n`);

  await at(moment);

  return value;
}

const inputs: Readonly<Record<string, object>> = {
  'yard.dig': { bed: 'north' },
  'yard.plant': { seed: 'peas' },
};

const input = inputs[operation] ?? { page: 'peas' };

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

const bench = buildBench({ at });

const yard = buildYard({
  dig: () => reach('dig', 'dug', 'in-prepare'),
  fetch: () => reach('fetch', 'a page', 'in-attempt'),
  plant: () => {
    appendFileSync(effectsPath, 'plant\n');
  },
});

interface SettledTables {
  readonly kernel_notices: { readonly state: string };
  readonly kernel_questions: { readonly state: string };
  readonly kernel_sends: { readonly state: string };
  readonly threads_threads: { readonly is_stepping: number };
  readonly threads_messages: { readonly state: string };
  readonly desk_records: { readonly seq: number; readonly body: string };
  readonly bench_results: { readonly seq: number; readonly body: string };
  readonly crew_sessions: { readonly session: string };
}

// Declared before the host starts, since a step reads the state as soon as one runs.
const owner = buildOwner<SettledTables>('kernel', []);
const isNew = !existsSync(dataPath);

const opened = await openSqliteStore(dataPath, {
  onCommitHookError: (error) => {
    console.error(error);
  },
});

invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

// Time runs fast, so a send's wait before it tries again passes in the test's limit.
const speed = 20;
const startMs = systemClock.now();
const store = opened.store;

const clock: Clock = {
  now: () => Math.round(startMs + (systemClock.now() - startMs) * speed),
  sleep: (durationMs, signal) => systemClock.sleep(durationMs / speed, signal),
};

const service = threads.create({
  actorID: 'assistant',
  userID: 'user',
  operationsFor: (kind) =>
    kind === 'crew' ? ['crew.spawn', 'crew.note'] : ['yard.dig', 'yard.fetch', 'yard.plant'],
  isKindNamed: () => true,
  wakeLimit: { times: 20, tells: 'home' },
});

const allow: Ruling = { kind: 'allow', reason: { text: 'fine', credits: [] } };
const ask: Ruling = { kind: 'ask', reason: { text: 'check first', credits: [] } };

// Each planting waits for the user.
function policy(...[, asked]: Parameters<Policy>): ReturnType<Policy> {
  const ruling = asked.operation === 'yard.plant' && asked.check.kind === 'new' ? ask : allow;

  return Promise.resolve(ruling);
}

const plan = {
  keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 11)),
  clock,
  ids: {
    uuid: () => crypto.randomUUID(),
    bytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
  },
  roles: { assistant: 'Assistant', user: 'User' },
  features: [desk.feature, crew.feature, bench.feature, yard],
  services: [service],
  policy,
  outbox: { get: () => service.outbox },
};

// The threads service acts as the assistant and reads the user's words by fixed IDs.
if (isNew) {
  const created = await createInstallation(
    { ...store, close: () => Promise.resolve() },
    {
      ...plan,
      build: () => buildTestPlan(plan),
      imports: [],
      importedActors: [
        { role: 'assistant', id: 'assistant', label: 'Assistant' },
        { role: 'user', id: 'user', label: 'User' },
      ],
    },
  );

  invariant(created.kind === 'created', `nixie was not installed: ${JSON.stringify(created)}`);
}

const started = await startInstalledHost(store, plan);

invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

const host = started.host;
const threadID = pickThreadID();
const user = host.actors.get('user');

invariant(user !== undefined, 'nixie has no user');

const you = host.capability(user, ['kernel.questions', 'kernel.answer']);

if (isNew) {
  await host.writePorts(async (wired) => {
    await desk.work.open(wired, { id: 'home', name: 'Home', cause: [] });
    await crew.work.open(wired, { id: 'job', name: 'Job', cause: [], startedBy: 'home' });
    await crew.work.begin(wired, 'job', { run: { type: 'crew.run', id: 'job' } });
    await bench.work.open(wired, { id: 'bench', name: 'Bench', cause: [] });

    await desk.messages.deliver(wired, threadID, 'text', {
      key: 'go',
      value: { text: 'go' },
      copies: [],
      wake: true,
    });
  });
}

// The user approves what the last process asked about.
const listed = await you.act('kernel.questions', { state: 'open' });

invariant(listed.kind === 'done', `the questions were not read: ${JSON.stringify(listed)}`);

for (const question of listed.value) {
  invariant(question.description.kind === 'drawn', 'each question has a description');

  await you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });
}

// asked: the step has ended, and its question waits for the user.
if (holdAt === 'asked') {
  await waitForAsked();

  console.log(`at ${holdAt}`);

  await new Promise(() => {});
}

let state = await readState();

while (state.isBusy) {
  await systemClock.sleep(checkMs, new AbortController().signal);

  state = await readState();
}

await host.stop();

console.log(`kept ${JSON.stringify(state.kept)}`);

function readState() {
  return store.withReadTransaction(async (tx) => {
    const db = owner.toTables(tx);

    const notices = await db
      .selectFrom('kernel_notices')
      .select('state')
      .where('state', '=', 'pending')
      .execute();

    const questions = await db
      .selectFrom('kernel_questions')
      .select('state')
      .where('state', '=', 'open')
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

    const kept = isBench ? 'bench_results' : 'desk_records';

    const records = await db.selectFrom(kept).selectAll().orderBy('seq').execute();
    const sessions = await db.selectFrom('crew_sessions').select('session').execute();

    const busy = notices.length + questions.length + sends.length + steps.length;

    return {
      isBusy: busy > 0 || messages.some((message) => message.state === 'unread'),
      isAsked: questions.length > 0 && steps.length === 0,
      held: messages.filter((message) => message.state === 'held').length,
      kept: {
        transcript: records.map((record) => record.body),
        sessions: sessions.map((row) => row.session),
        held: messages.filter((message) => message.state === 'held').length,
      },
    };
  });
}

function pickThreadID(): string {
  if (isCrew) {
    return 'job';
  }

  return isBench ? 'bench' : 'home';
}

async function waitForAsked(): Promise<void> {
  let read = await readState();

  while (!read.isAsked) {
    await systemClock.sleep(checkMs, new AbortController().signal);

    read = await readState();
  }
}

async function waitForHeld(): Promise<void> {
  let read = await readState();

  while (read.held === 0) {
    await systemClock.sleep(checkMs, new AbortController().signal);

    read = await readState();
  }
}
