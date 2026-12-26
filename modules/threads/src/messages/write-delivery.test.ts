import { expect, test } from 'bun:test';
import { defineFeature, field } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import type { ThreadsOptions } from '../service/types.ts';
import { buildDesk } from '../test-utils/build-desk.ts';
import { buildScript } from '../test-utils/build-script.ts';
import { threads } from '../threads.ts';
import type { Delivery, FileRefusal, GiveFiles, GivenFiles, Text } from '../types.ts';
import { text } from './own-types.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const given: GivenFiles[] = [];
  const answer: { refusal: FileRefusal | null } = { refusal: null };

  const giveFiles: GiveFiles = (_wired, request) => {
    given.push(request);

    return Promise.resolve(answer.refusal);
  };

  const buildService = (options: Pick<ThreadsOptions, 'giveFiles'>) =>
    threads.create({
      actorID: 'assistant',
      userID: user.id,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'home' },
      ...options,
    });

  const desk = buildDesk({ model: buildScript({}) });

  const first = await startTestHost({
    features: [desk.feature],
    services: [buildService({ giveFiles })],
    actors: [user],
  });

  await first.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'job', cause: [] });
  });

  const running = { host: first };

  return {
    user,
    given,
    answer,

    // Starts nixie again with no giveFiles, as a distribution without the files service does.
    restartWithoutFiles: async () => {
      running.host = await running.host.restart([desk.feature], [buildService({})]);
    },
    readSent: () =>
      running.host.read(desk.feature, (tx) => desk.work.readRecord(tx.wired, 'job', { limit: 10 })),
    sendText: (delivery: Delivery<Text>) =>
      running.host.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, 'job', 'text', delivery),
      ),
    sendNote: () =>
      running.host.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, 'job', 'note', {
          key: 'note-1',
          value: { words: 'water the beans', dueAtMs: 9 },
          copies: [],
          wake: true,
        }),
      ),
    readRecord: async () => {
      const page = await running.host.read(desk.feature, (tx) =>
        desk.work.readRecord(tx.wired, 'job', { limit: 10 }),
      );

      return page.map((message) => message.value);
    },
  };
}

test('it gives the files of a text as the feature that sends it, when it names nobody else', async () => {
  const ctx = await setupTest();

  const value = { text: 'look', fileIDs: ['file-1'] };

  const sent = await ctx.sendText({ key: 'look', value, copies: [], wake: true });

  expect({ sent, given: ctx.given }).toStrictEqual({
    sent: { kind: 'accepted', messageID: expect.any(String), wakes: true },
    given: [
      {
        schema: z.toJSONSchema(text.value),
        value,
        threadID: 'job',
        message: {
          type: 'threads.message',
          id: sent.kind === 'accepted' ? sent.messageID : '',
        },
        from: { kind: 'feature', name: 'desk' },
      },
    ],
  });
});

test('it gives the files of a text as the thread that sends it', async () => {
  const ctx = await setupTest();

  await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    copies: [],
    wake: true,
    from: { thread: 'home' },
  });

  expect(ctx.given.map((request) => request.from)).toStrictEqual([
    { kind: 'thread', threadID: 'home' },
  ]);
});

test('it keeps the thread a message tells of, and takes it for no sender', async () => {
  const ctx = await setupTest();

  const plain = { value: { text: 'look' }, copies: [], wake: true };

  await ctx.sendText({ ...plain, key: 'none' });
  await ctx.sendText({ ...plain, key: 'about', about: 'shed' });

  const messages = await ctx.readSent();

  expect(messages.map((message) => [message.from, message.about])).toStrictEqual([
    [{ kind: 'feature', name: 'desk' }, undefined],
    [{ kind: 'feature', name: 'desk' }, 'shed'],
  ]);
});

test('it gives the files of a text as the action that sends it', async () => {
  const ctx = await setupTest();

  const action = { id: 'action-1', actor: ctx.user, cause: [] };

  await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    copies: [],
    wake: true,
    from: { action },
  });

  expect(ctx.given.map((request) => request.from)).toStrictEqual([{ kind: 'action', action }]);
});

test('it gives the files of the thread that the feature names in its place', async () => {
  const ctx = await setupTest();

  await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    copies: [],
    wake: true,
    givenBy: 'home',
  });

  expect(ctx.given.map((request) => request.from)).toStrictEqual([
    { kind: 'thread', threadID: 'home' },
  ]);
});

test.each(['no-file', 'too-many-files'] as const)(
  'it keeps nothing of a text whose files are refused with %s, and answers why',
  async (kind) => {
    const ctx = await setupTest();

    ctx.answer.refusal = { kind, fileID: 'file-1' };

    const sent = await ctx.sendText({
      key: 'look',
      value: { text: 'look', fileIDs: ['file-1'] },
      copies: [],
      wake: true,
    });

    const record = await ctx.readRecord();

    expect({ sent, record }).toStrictEqual({ sent: { kind, fileID: 'file-1' }, record: [] });
  },
);

test('it gives nothing again for a key it was sent before', async () => {
  const ctx = await setupTest();

  const delivery = {
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    copies: [],
    wake: true,
  };

  await ctx.sendText(delivery);

  ctx.answer.refusal = { kind: 'no-file', fileID: 'file-1' };

  const repeat = await ctx.sendText(delivery);

  expect({ repeat, given: ctx.given.length }).toStrictEqual({
    repeat: {
      kind: 'accepted',
      messageID: expect.any(String),
      wakes: true,
      isRepeat: true,
    },
    given: 1,
  });
});

test('it asks to give nothing for a type that marks no file', async () => {
  const ctx = await setupTest();
  const sent = await ctx.sendNote();

  expect({ sent: sent.kind, given: ctx.given }).toStrictEqual({ sent: 'accepted', given: [] });
});

test('it asks to give the files of a type whose mark sits in a definition', async () => {
  const given: unknown[] = [];

  const album = z.object({
    cover: field.file(),
    get inside() {
      return z.array(album);
    },
  });

  const shelved = threads.messages.type({ value: z.object({ album }) });

  const kit = defineFeature<object>()({
    name: 'shelf',
    subjects: {},
    migrations: [],
    uses: { threads: threads.messages.use({ album: shelved }) },
  });

  const desk = buildDesk({ model: buildScript({}) });

  const testHost = await startTestHost({
    features: [desk.feature, kit.feature({ operations: {} })],
    services: [
      threads.create({
        actorID: 'assistant',
        userID: 'user',
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 4, tells: 'home' },
        giveFiles: (_wired, request) => {
          given.push(request.value);

          return Promise.resolve(null);
        },
      }),
    ],
  });

  await testHost.write(desk.feature, (tx) => desk.work.open(tx.wired, { id: 'home', cause: [] }));

  const value = { album: { cover: 'file-1', inside: [{ cover: 'file-2', inside: [] }] } };

  await testHost.host.writePorts((wired) =>
    kit.uses.threads.deliver(wired, 'home', 'album', {
      key: 'album-1',
      value,
      copies: [],
      wake: true,
    }),
  );

  expect(given).toStrictEqual([value]);
});

test('it refuses a text that names a file when the distribution passes no giveFiles', async () => {
  const ctx = await setupTest();

  await ctx.restartWithoutFiles();

  const sent = await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1', 'file-2'] },
    copies: [],
    wake: true,
  });

  const record = await ctx.readRecord();

  expect({ sent, record }).toStrictEqual({
    sent: { kind: 'no-file', fileID: 'file-1' },
    record: [],
  });
});

test.each([{ text: 'look' }, { text: 'look', fileIDs: [] }])(
  'it delivers a text that names no file, as %j, when the distribution passes no giveFiles',
  async (value) => {
    const ctx = await setupTest();

    await ctx.restartWithoutFiles();

    const sent = await ctx.sendText({ key: 'look', value, copies: [], wake: true });
    const record = await ctx.readRecord();

    expect({ sent: sent.kind, record }).toStrictEqual({ sent: 'accepted', record: [value] });
  },
);
