import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conversation } from '@heynixie/conversation';
import type { ReceivedItem } from '@heynixie/conversation';
import { openLocalKeyRing } from '@heynixie/events';
import { allowAll, startHost } from '@heynixie/kernel';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildNixieConversation } from './build-nixie-conversation.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-conversation-files-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = await openSqliteStore(join(folder, 'data.db'), { onCommitHookError: () => {} });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const inbox = conversation();

  const started = await startHost(
    {
      store: opened.store,
      keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
      clock: manualClock(1_800_000_000_000),
      ids: createTestIDs(),
      features: [inbox.feature],
      policy: allowAll,
      policyTimeoutMs: 5000,
      actors: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
      coreSubjects: [],
      bind: () => {},
    },
    { mode: 'install' },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const owner = host.actors.get('owner');
  const assistant = host.actors.get('assistant');

  invariant(owner !== undefined && assistant !== undefined, 'the host has no owner or assistant');
  onTestFinished(() => host.stop());

  const thread = buildNixieConversation(
    inbox,
    host.capability(assistant, ['conversation.post']),
    {},
  );

  return {
    folder,
    ownerID: owner.id,
    owner: host.capability(owner, [
      'conversation.post',
      'conversation.read',
      'conversation.forget',
    ]),
    stop: () => host.stop(),
    deliver: (sender: string, item: Omit<ReceivedItem, 'source'>) =>
      host.writePorts((wired) =>
        inbox.deliverFrom(sender)(wired, {
          ...item,
          source: { type: 'conversation.message', id: item.key },
        }),
      ),
    readThread: () => host.writePorts((wired) => thread.read(wired, null, 10)),
    readDataFiles: () =>
      readdirSync(folder).map((name) => ({
        name,
        bytes: readFileSync(join(folder, name)).toString('latin1'),
      })),
  };
}

test('it keeps live message text out of every data file while read still returns it', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'sentinel-quartz-lantern-7710' });
  await ctx.deliver('garden-bot', { key: 'probe/7', text: 'sentinel-maple-kettle-3048' });

  const read = await ctx.owner.act('conversation.read', {});

  const files = ctx.readDataFiles();

  expect({
    read,
    names: files.map((entry) => entry.name),
    holdingText: files
      .filter((entry) => /sentinel-(?:quartz-lantern-7710|maple-kettle-3048)/u.test(entry.bytes))
      .map((entry) => entry.name),
    holdingSender: files.some((entry) => entry.bytes.includes('garden-bot')),
  }).toStrictEqual({
    read: {
      kind: 'done',
      actionID: expect.any(String),
      sources: expect.any(Array),
      value: [
        {
          messageID: expect.any(String),
          atMs: 1_800_000_000_000,
          author: { kind: 'actor', actorID: ctx.ownerID },
          state: 'present',
          text: 'sentinel-quartz-lantern-7710',
        },
        {
          messageID: expect.any(String),
          atMs: 1_800_000_000_000,
          author: { kind: 'sender', sender: 'garden-bot' },
          state: 'present',
          text: 'sentinel-maple-kettle-3048',
        },
      ],
    },
    names: expect.arrayContaining(['data.db', 'data.db-wal']),
    holdingText: [],
    holdingSender: true,
  });
});

test('it leaves no trace of forgotten text in the data files after stop', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'sentinel-copper-teapot-5821' });

  invariant(posted.kind === 'done', `the post did not run: ${JSON.stringify(posted)}`);

  await ctx.owner.act('conversation.forget', { messageID: posted.value.messageID });
  await ctx.stop();

  const files = ctx.readDataFiles();

  expect({
    names: files.map((entry) => entry.name),
    holdingText: files
      .filter((entry) => entry.bytes.includes('sentinel-copper-teapot-5821'))
      .map((entry) => entry.name),
    holdingKind: files.some((entry) => entry.bytes.includes('conversation.posted')),
  }).toStrictEqual({
    names: expect.arrayContaining(['data.db']),
    holdingText: [],
    holdingKind: true,
  });
});

test('it keeps the name of a delivered file out of every data file', async () => {
  const ctx = await setupTest();

  await ctx.deliver('pantry-scanner', {
    key: 'chart/4',
    text: 'Seed tally',
    file: {
      file: 'file-4',
      name: 'sentinel-hazel-ledger-1193.csv',
      bytes: 80,
      mediaType: 'text/csv',
    },
  });

  const files = ctx.readDataFiles();

  expect({
    holdingName: files
      .filter((entry) => entry.bytes.includes('sentinel-hazel-ledger-1193'))
      .map((entry) => entry.name),
    holdingSender: files.some((entry) => entry.bytes.includes('pantry-scanner')),
  }).toStrictEqual({ holdingName: [], holdingSender: true });
});

test('#buildNixieConversation gives a reminder the reminder type, a task message the task type, and another sender none', async () => {
  const ctx = await setupTest();

  await ctx.deliver('reminders', { key: 'r-1', text: 'Dentist at nine' });
  await ctx.deliver('tasks', { key: 't-1', text: 'The report is ready' });
  await ctx.deliver('garden-bot', { key: 'g-1', text: 'Soil is dry' });

  const read = await ctx.readThread();

  expect(read).toStrictEqual({
    kind: 'messages',
    messages: [
      {
        messageID: expect.any(String),
        shortID: expect.stringMatching(/^msg_\w{4}$/u),
        source: { type: 'conversation.message', id: expect.any(String) },
        atMs: 1_800_000_000_000,
        from: 'sender',
        sender: 'reminders',
        messageType: 'reminder',
        text: 'Dentist at nine',
      },
      {
        messageID: expect.any(String),
        shortID: expect.stringMatching(/^msg_\w{4}$/u),
        source: { type: 'conversation.message', id: expect.any(String) },
        atMs: 1_800_000_000_000,
        from: 'sender',
        sender: 'tasks',
        messageType: 'task-messages',
        text: 'The report is ready',
      },
      {
        messageID: expect.any(String),
        shortID: expect.stringMatching(/^msg_\w{4}$/u),
        source: { type: 'conversation.message', id: expect.any(String) },
        atMs: 1_800_000_000_000,
        from: 'sender',
        sender: 'garden-bot',
        text: 'Soil is dry',
      },
    ],
  });
});
