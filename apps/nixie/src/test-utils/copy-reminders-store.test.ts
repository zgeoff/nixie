import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { field, openInstallation } from '@heynixie/kernel';
import { manualClock, startManualHost } from '@heynixie/kernel/test-utils';
import { openRootKeyRing } from '@heynixie/store-sqlite';
import {
  openInlineStore,
  readTableRows,
  throwHookFailure,
} from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { buildNixie } from '../start/build-nixie.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { buildScriptedModels } from './build-scripted-models.ts';
import { copyRemindersStore } from './copy-reminders-store.ts';
import { createTestStack } from './create-test-stack.ts';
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

  expect({ revisions: revisions.length, states: states.toSorted() }).toStrictEqual({
    revisions: 4,
    states: ['cancelled', 'cancelled', 'cancelled', 'delivered'],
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
test('it runs its workers beside a leftover reminder timer and leaves the timer pending', async () => {
  const ctx = await setupTest();
  const files = await copyRemindersStore(ctx.folder, 'waiting');
  const started = await ctx.startManual(files);

  const readPending = () =>
    readTableRows(files.dataPath, 'timers_timers').filter(
      (row) => row['topic'] === 'reminders' && row['state'] === 'pending',
    );

  const before = readPending();

  ctx.clock.advance(3 * 24 * 60 * 60 * 1000);

  await started.runWorker('timers.due-timers');

  expect({ count: before.length, after: readPending() }).toStrictEqual({ count: 2, after: before });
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
    detail: expect.stringMatching(/Start release 0\.213\.0.*move-reminders-to-triggers\.md/u),
  });
});
