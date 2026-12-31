import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { defineFeature, done, field, openInstallation } from '@heynixie/kernel';
import { manualClock, startManualHost } from '@heynixie/kernel/test-utils';
import { openRootKeyRing } from '@heynixie/store-sqlite';
import {
  openInlineStore,
  readTableRows,
  throwHookFailure,
} from '@heynixie/store-sqlite/test-utils';
import { threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixie } from '../start/build-nixie.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { buildScriptedModels } from './build-scripted-models.ts';
import { copyRemindersStore } from './copy-reminders-store.ts';
import { createTestStack } from './create-test-stack.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-reminders-store-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  // An hour after the store's last write, so its approval card is still open.
  const clock = manualClock(Date.parse('2026-03-02T11:00:00.000Z'));
  const scripted = buildScriptedProvider();

  const deps = {
    clock,
    ids: systemIDs,
    log: throwHookFailure,
    model: { ...buildScriptedModels(), harness: () => scripted.provider },
  };

  return {
    clock,
    deps,
    folder,
    scripted,
    start: async (files: InstalledStore) => {
      const started = await startInlineNixie({ ...files, homeZone: 'UTC' }, deps);

      invariant(started.kind === 'started', () => JSON.stringify(started));

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return started.nixie;
    },

    // Starts the host itself, with no check of the store, and runs a worker only when asked.
    startManual: async (files: InstalledStore) => {
      const key = openRootKeyRing(files.rootKeyPath);

      invariant(key.kind === 'opened', 'the root key opens');

      const store = await openInlineStore(files.dataPath, deps);

      stack.defer(() => store.close());

      const installation = await openInstallation(store, { ...key, ...deps, roles: NIXIE_ROLES });

      invariant(installation.kind === 'opened', 'the store is installed');

      const nixie = buildNixie(installation.actors, { ...deps, homeZone: 'UTC' });

      stack.defer(() => nixie.built.search.close());

      const started = await startManualHost(installation, nixie.plan, 'running');

      invariant(started.kind === 'started', () => JSON.stringify(started));

      stack.defer(async () => {
        await started.host.stop({ graceMs: 0 });
      });

      await nixie.built.assistant.openConversation(started.host);

      const you = started.host.capability(installation.actors.owner, nixie.capabilities.for('you'));

      return {
        ...started,
        you,
        post: (text: string) => you.act('conversation.post', { text }),
      };
    },
  };
}

test('it opens the thread that holds a delivered reminder once no reminder waits', async () => {
  const ctx = await setupTest();
  const files = await copyRemindersStore(ctx.folder, 'settled');
  const nixie = await ctx.start(files);

  const read = await nixie.you.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse('conversation'),
  });

  invariant(read.kind === 'done', () => JSON.stringify(read));

  expect(read.value.messages.filter((message) => message.author.kind === 'reminder')).toStrictEqual(
    [expect.objectContaining({ text: expect.stringContaining('Water the tulips in the far bed') })],
  );
});

test('it keeps the old reminder tables and their recorded migrations', async () => {
  const ctx = await setupTest();
  const files = await copyRemindersStore(ctx.folder, 'settled');

  await ctx.start(files);

  const revisions = readTableRows(files.dataPath, 'storage_revisions').filter(
    (row) => row['owner'] === 'reminders',
  );

  const states = readTableRows(files.dataPath, 'reminders_items').map((row) => row['state']);

  expect({ revisions: revisions.length, states }).toStrictEqual({
    revisions: 4,
    states: expect.toIncludeSameMembers(['cancelled', 'cancelled', 'cancelled', 'delivered']),
  });
});

test('it rejects the open approval card of a reminder operation', async () => {
  const ctx = await setupTest();
  const files = await copyRemindersStore(ctx.folder, 'settled');
  const nixie = await ctx.start(files);
  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', () => JSON.stringify(open));

  const card = open.value.find((question) => question.operation === 'reminders.set');

  invariant(card?.description.kind === 'drawn', 'the card is open');

  const answered = await nixie.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'reject',
    seenDescriptionVersion: card.description.version,
  });

  const left = await nixie.you.act('kernel.questions', { state: 'open' });

  expect({ answered: answered.kind, left }).toStrictEqual({
    answered: 'done',
    left: expect.objectContaining({ value: [] }),
  });
});

// The timers of a reminder that still waits have no handler left, which is what a leftover timer is.
// The start check keeps nixie off such a store, so this one starts the host under it.
test("it posts a trigger's note beside a leftover reminder timer, and leaves that timer pending", async () => {
  const ctx = await setupTest();
  const files = await copyRemindersStore(ctx.folder, 'waiting');
  const started = await ctx.startManual(files);

  const readPending = () =>
    readTableRows(files.dataPath, 'timers_timers').filter(
      (row) => row['topic'] === 'reminders' && row['state'] === 'pending',
    );

  const before = readPending();

  // After the repeating reminder's next time, so the leftover timer is overdue first.
  const set = await started.you.act('threads.wait', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
    when: { on: 'time.at', match: { at: Date.parse('2026-03-04T09:00:00.000Z') } },
    note: 'Turn the compost',
  });

  invariant(set.kind === 'done', () => JSON.stringify(set));

  ctx.clock.advance(3 * 24 * 60 * 60 * 1000);

  await started.runWorker('timers.due-timers');

  const read = await started.you.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  });

  invariant(read.kind === 'done', () => JSON.stringify(read));

  expect({
    last: read.value.messages.at(-1)?.text,
    count: before.length,
    after: readPending(),
  }).toStrictEqual({
    last: expect.stringContaining('Turn the compost'),
    count: 2,
    after: before,
  });
});

test('it answers in the conversation that holds a delivered reminder', async () => {
  const ctx = await setupTest();
  const files = await copyRemindersStore(ctx.folder, 'settled');
  const started = await ctx.startManual(files);

  ctx.scripted.push({ text: 'The tulips are watered.' });

  await started.post('Are the tulips done?');
  await started.runWorker('threads.conversation-1');

  expect(JSON.stringify(ctx.scripted.requests[0]?.messages)).toContain(
    'Water the tulips in the far bed',
  );
});

test('it refuses to start on a store with a reminder that still waits, and names the release to start first', async () => {
  const ctx = await setupTest();
  const files = await copyRemindersStore(ctx.folder, 'waiting');
  const started = await startInlineNixie({ ...files, homeZone: 'UTC' }, ctx.deps);

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'waiting-reminders',
    detail: expect.stringMatching(
      /Start release 0\.213\.0, set a trigger .*, cancel the reminder/u,
    ),
  });
});

// Releases before 0.207.0 posted a due reminder as a message of the reminders feature, and the test
// posts one through a feature of that name.
test('it opens a reminder that an older release posted as its own kind of message', async () => {
  const ctx = await setupTest();
  const files = await writeInstalledStore(ctx.folder);

  const arrival = z.object({
    name: z.string(),
    note: z.string(),
    setFor: z.string(),
    late: z.string().nullable(),
  });

  const due = threads.messages.type({ value: arrival });

  const kit = defineFeature<object>()({
    name: 'reminders',
    subjects: {},
    migrations: [],
    uses: { messages: threads.messages.use({ due }) },
  });

  const post = kit.operation({
    description: 'Posts a due reminder.',
    input: z.object({}),
    output: z.object({}),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Post a due reminder.', fields: [] }),
    apply: async (tx) => {
      await kit.uses.messages.deliver(tx.wired, CONVERSATION_THREAD_ID, 'due', {
        key: 'reminder-1',
        value: { name: 'Vents', note: 'Open the vents', setFor: 'Monday at 07:00', late: null },
        wake: false,
      });

      return done({});
    },
  });

  const older = await startTestNixie({
    config: { ...files, homeZone: 'UTC' },
    deps: ctx.deps,
    add: () => ({
      features: [kit.feature({ operations: { 'reminders.post': post } })],
      rows: { 'reminders.post': ['you'] },
    }),
  });

  invariant(older.kind === 'started', () => JSON.stringify(older));

  await older.nixie.you.actByName('reminders.post', {});
  await older.nixie.stop({ graceMs: 0 });

  const nixie = await ctx.start(files);

  const read = await nixie.you.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  });

  invariant(read.kind === 'done', () => JSON.stringify(read));

  expect(read.value.messages.map((message) => message.text)).toStrictEqual([
    'Reminder: Open the vents\nName: Vents\nIt was set for Monday at 07:00.',
  ]);
});
