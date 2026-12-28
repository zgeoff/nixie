import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { readErrorStatus } from '@heynixie/contract';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import {
  openInlineStore,
  readTableRows,
  throwHookFailure,
} from '@heynixie/store-sqlite/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { readOldInstall } from '../test-utils/upgrade/read-old-install.ts';
import { startUpgradeNixie } from '../test-utils/upgrade/start-upgrade-nixie.ts';
import { writeOldInstall } from '../test-utils/upgrade/write-old-install.ts';
import { writeRestoredOldInstall } from '../test-utils/upgrade/write-restored-old-install.ts';
import { systemIDs } from './system-ids.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';

// An installation made and used without agents, which today's nixie then starts on.
async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-upgrade-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const old = await writeOldInstall(folder);

  // Starts today's nixie at the time the old one stopped, until the test ends or stops it. The IDs
  // are random, so none collides with one the old installation drew.
  const start = async () => {
    const scripted = buildScriptedProvider();

    const upgrade = await startUpgradeNixie({
      store: old.store,
      clock: manualClock(old.stoppedAtMs),
      ids: systemIDs,
      provider: scripted.provider,
    });

    stack.defer(upgrade.stop);

    return { ...upgrade, scripted };
  };

  return {
    old,
    start,

    // Starts on the old installation restored from its own backup, and signs a device in again,
    // because the restore ends every session.
    startRestored: async () => {
      await writeRestoredOldInstall(old, join(folder, 'backup'));

      const started = await start();
      const session = await signInDevice(started.nixie, 'New phone');

      return { started, client: started.connect(session.token) };
    },

    // Has the next start build every projection again from the log.
    markProjectionsStale: async () => {
      const store = await openInlineStore(old.store.dataPath, { log: throwHookFailure });

      try {
        await seedStaleProjections(store);
      } finally {
        await store.close();
      }
    },

    // The copies of the store that upgrades took.
    listUpgradeCopies: () =>
      readdirSync(folder).filter((name) => name.startsWith('nixie.db.schema-')),

    // The clear fields of each event that registered an agent. Read them once nixie has stopped.
    readAgentRecords: () =>
      readTableRows(old.store.dataPath, 'events_log')
        .filter((event) => event['kind'] === 'agents.agent-written')
        .map((event): unknown => JSON.parse(z.string().parse(event['clear']))),
  };
}

test('it reads the same old installation after an upgrade, and asks the model nothing', async () => {
  const ctx = await setupTest();
  const started = await ctx.start();
  const seen = await readOldInstall(started.connect(ctx.old.token));

  expect({ seen, requests: started.scripted.requests.length }).toStrictEqual({
    seen: ctx.old.seen,
    requests: 0,
  });
});

test('it upgrades an installation made before agents once over two starts, and records its assistant as the first agent under the same actor', async () => {
  const ctx = await setupTest();
  const first = await ctx.start();

  await first.stop();

  const second = await ctx.start();
  const listed = await second.nixie.you.act('agents.list', {});

  await second.stop();

  const assistant = ctx.old.seen.actors.find((actor) => actor.role === 'assistant');

  expect({
    listed,
    recorded: ctx.readAgentRecords(),
    copies: ctx.listUpgradeCopies(),
  }).toStrictEqual({
    listed: expect.objectContaining({
      value: {
        agents: [
          { agentID: expect.any(String), name: 'the assistant', state: 'active', isOriginal: true },
        ],
      },
    }),
    recorded: [expect.objectContaining({ actorID: assistant?.id, isOriginal: true })],
    copies: [expect.any(String)],
  });
});

test('it reads the same old installation after two rebuilds of every projection', async () => {
  const ctx = await setupTest();

  await ctx.markProjectionsStale();

  const first = await ctx.start();

  await first.stop();
  await ctx.markProjectionsStale();

  const second = await ctx.start();
  const seen = await readOldInstall(second.connect(ctx.old.token));

  expect({
    seen,
    requests: first.scripted.requests.length + second.scripted.requests.length,
  }).toStrictEqual({ seen: ctx.old.seen, requests: 0 });
});

test('it answers a press the old device sends again as before, and does nothing more', async () => {
  const ctx = await setupTest();
  const started = await ctx.start();

  const client = started.connect(ctx.old.token);

  const post = await client.act(
    'conversation.post',
    { text: 'When do the beans want water?' },
    { clientActionID: 'press-beans' },
  );

  const create = await client.act(
    'tasks.create',
    { name: 'Seed count', brief: 'Count the seed packets.', actions: [] },
    { clientActionID: 'press-seeds' },
  );

  const found: unknown = await client.find('conversation.post', 'press-beans');

  // A new message's answer comes after any work that a repeat would have started.
  started.scripted.push({ text: 'Tomorrow too.' });

  await client.act('conversation.post', { text: 'And tomorrow?' }, { clientActionID: 'press-new' });

  await waitFor(() => {
    expect(started.scripted.countLeft()).toBe(0);
  });

  const after = await readOldInstall(client);

  expect({
    post,
    create,
    found,
    requests: started.scripted.requests.length,
    messages: after.conversation.length,
    tasks: after.tasks.length,
  }).toStrictEqual({
    post: ctx.old.answers.post,
    create: ctx.old.answers.create,
    found: ctx.old.answers.post,
    requests: 1,
    messages: ctx.old.seen.conversation.length + 2,
    tasks: 2,
  });
});

test('it runs the check once you approve its old card, with its old tools and your persona, and takes no second answer', async () => {
  const ctx = await setupTest();
  const first = await ctx.start();

  const client = first.connect(ctx.old.token);
  const card = ctx.old.seen.questions.find((question) => question.operation === 'notebook.write');

  invariant(card?.description.kind === 'drawn', 'the old installation left the card of the note');

  const answer = {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  } as const;

  first.scripted.push({ text: 'The note is written.' });

  await client.act('kernel.answer', answer);

  await waitFor(() => {
    expect(first.scripted.countLeft()).toBe(0);
  });

  const again = await client.act('kernel.answer', answer);

  await first.stop();

  const second = await ctx.start();
  const after = await readOldInstall(second.connect(ctx.old.token));

  const [request] = first.scripted.requests;

  expect({
    again,
    tools: request?.tools.map((tool) => tool.name).toSorted(),
    system: request?.system,
    notes: after.notes.map((note) => note.title),
    requests: [first.scripted.requests.length, second.scripted.requests.length],
  }).toStrictEqual({
    again: expect.objectContaining({
      kind: 'done',
      value: expect.objectContaining({ kind: 'closed' }),
    }),
    tools: ctx.old.checkTools,
    system: expect.stringContaining('You are brisk, and you name the bed you mean.'),
    notes: ['Greenhouse'],
    requests: [1, 0],
  });
});

test("it holds a restored old installation, and ends the old device's session", async () => {
  const ctx = await setupTest();
  const restored = await ctx.startRestored();

  const oldDevice = restored.started.connect(ctx.old.token);

  const refused = await toSettledResult(oldDevice.act('kernel.status', {}));
  const status = await restored.client.act('kernel.status', {});

  invariant(refused.status === 'rejected', 'the old session ended');
  invariant(status.kind === 'done', `the status read ended ${status.kind}`);

  expect({
    oldDevice: readErrorStatus(refused.reason),
    holds: status.value.holds.map((hold) => hold.reason),
  }).toStrictEqual({ oldDevice: 401, holds: ['kernel.restored'] });
});

test('it runs nothing you approve on a restored old installation until you resume, then runs it once', async () => {
  const ctx = await setupTest();
  const restored = await ctx.startRestored();

  const card = ctx.old.seen.questions.find((question) => question.operation === 'notebook.write');

  invariant(card?.description.kind === 'drawn', 'the old installation left the card of the note');

  restored.started.scripted.push({ text: 'The note is written.' });

  await restored.client.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await waitForQuiet();

  const held = await readOldInstall(restored.client);

  const heldRequests = restored.started.scripted.requests.length;

  await restored.client.act('kernel.resume', {});

  await waitFor(() => {
    expect(restored.started.scripted.countLeft()).toBe(0);
  });

  const resumed = await readOldInstall(restored.client);

  expect({
    held: [heldRequests, held.notes.length],
    resumed: [restored.started.scripted.requests.length, resumed.notes.length],
  }).toStrictEqual({ held: [0, 0], resumed: [1, 1] });
});

test('it repeats no report and opens no second run when you resume a restored old installation', async () => {
  const ctx = await setupTest();
  const restored = await ctx.startRestored();

  await restored.client.act('kernel.resume', {});

  // A new message's answer comes after any work that the resume would have started.
  restored.started.scripted.push({ text: 'All is as you left it.' });

  await restored.client.act('conversation.post', { text: 'Where were we?' });

  await waitFor(() => {
    expect(restored.started.scripted.countLeft()).toBe(0);
  });

  const after = await readOldInstall(restored.client);

  expect({
    requests: restored.started.scripted.requests.length,
    reports: after.conversation.filter(
      (message) => message.state === 'present' && message.text?.startsWith('Report from') === true,
    ).length,
    runs: after.tasks.map((task) => task.run?.runID ?? null),
    cards: after.questions.map((question) => [question.id, question.actionID]),
  }).toStrictEqual({
    requests: 1,
    reports: 1,
    runs: ctx.old.seen.tasks.map((task) => task.run?.runID ?? null),
    cards: ctx.old.seen.questions.map((question) => [question.id, question.actionID]),
  });
});
