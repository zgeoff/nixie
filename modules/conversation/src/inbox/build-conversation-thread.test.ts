import { expect, test } from 'bun:test';
import type { PolicyInput } from '@heynixie/kernel';
import { allowAll } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { buildDoorbell } from '../test-utils/build-doorbell.ts';
import { buildGarden } from '../test-utils/build-garden.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { readLogEvents } from '../test-utils/read-log-events.ts';
import type { ThreadOptions } from '../types.ts';

async function setupTest() {
  const inbox = conversation({ giveFiles: () => Promise.resolve(null) });
  const assistant = { id: 'assistant', label: 'Assistant' };
  const judged: PolicyInput[] = [];

  const testHost = await startTestHost({
    features: [
      inbox.feature,
      buildGarden(inbox.deliverFrom('garden-bot')),
      buildDoorbell(inbox.deliverFrom('front-door')),
    ],
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
    policy: (_wired, input) => {
      judged.push(input);

      return allowAll();
    },
    startMs: 1_800_000_000_000,
  });

  const buildThread = (options: ThreadOptions) =>
    inbox.thread(testHost.host.capability(assistant, ['conversation.post']), options);

  return {
    owner: testHost.capability(),
    judged,
    readEvents: () => readLogEvents(testHost.store),
    readThread: (options: ThreadOptions, afterMessageID: string | null) =>
      testHost.write(inbox.feature, (tx) =>
        buildThread(options).read(tx.wired, afterMessageID, 10),
      ),
    deliverReply: (key: string, text: string) =>
      testHost.write(inbox.feature, (tx) =>
        buildThread({}).deliver(tx.wired, { key, text, final: true }),
      ),
  };
}

test("it reads the owner's messages and the assistant's replies, oldest first, with short IDs", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Book a table for two' });
  await ctx.deliverReply('turn-1/reply', 'Booked for eight');

  const read = await ctx.readThread({}, null);

  expect(read).toStrictEqual({
    kind: 'messages',
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'owner',
        shortID: expect.stringMatching(/^msg_\w{4}$/u),
        text: 'Book a table for two',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'assistant',
        shortID: expect.stringMatching(/^msg_\w{4}$/u),
        text: 'Booked for eight',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
    ],
  });
});

test('it reads a line after the text for each file a message holds that has not gone', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Which lily?', files: ['lily', 'gone'] });

  const lily = { shortID: 'fle_ab12', name: 'lily.png', mediaType: 'image/png', bytes: 8 };

  const files = new Map([['lily', lily]]);

  const read = await ctx.readThread(
    { readFile: (_wired, fileID) => Promise.resolve(files.get(fileID) ?? null) },
    null,
  );

  expect(read).toMatchObject({
    messages: [
      { text: 'Which lily?\n<file id="fle_ab12" name="lily.png" type="image/png" bytes="8"/>' },
    ],
  });
});

test('it reads only the messages after the one named', async () => {
  const ctx = await setupTest();
  const first = await ctx.owner.act('conversation.post', { text: 'One' });

  await ctx.owner.act('conversation.post', { text: 'Two' });

  const read = await ctx.readThread({}, pickDoneValue(first).messageID);

  expect(read).toStrictEqual({
    kind: 'messages',
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'owner',
        shortID: expect.any(String),
        text: 'Two',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
    ],
  });
});

test('it writes no action and no event, and asks no policy, however often the thread is polled', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Morning' });

  const before = await ctx.readEvents();

  const judgedBefore = ctx.judged.length;

  await ctx.readThread({}, null);
  await ctx.readThread({}, null);
  await ctx.readThread({}, null);

  const after = await ctx.readEvents();

  expect({
    logBefore: before.map((event) => event.kind),
    judgedWhilePolling: ctx.judged.length - judgedBefore,
    addedWhilePolling: after.length - before.length,
  }).toStrictEqual({
    logBefore: [
      'kernel.action-started',
      'kernel.action-ruled',
      'kernel.action-ruled',
      'conversation.posted',
      'kernel.action-described',
      'kernel.action-settled',
    ],
    judgedWhilePolling: 0,
    addedWhilePolling: 0,
  });
});

test('it gives a delivered message the type the options map its sender to, and none to another sender', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  await ctx.owner.act('doorbell.ring', { key: 'ring/1' });

  const read = await ctx.readThread({ messageTypes: { 'garden-bot': 'soil-reading' } }, null);

  expect(read).toStrictEqual({
    kind: 'messages',
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'sender',
        sender: 'garden-bot',
        messageType: 'soil-reading',
        shortID: expect.any(String),
        text: 'Soil is dry in bed 3',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'sender',
        sender: 'front-door',
        shortID: expect.any(String),
        text: 'Parcel at the door',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
    ],
  });
});

test('it posts a repeated reply key once, and answers the repeat with the first receipt', async () => {
  const ctx = await setupTest();
  const first = await ctx.deliverReply('turn-1/reply', 'Booked for eight');
  const repeat = await ctx.deliverReply('turn-1/reply', 'Booked for eight');

  expect(repeat).toStrictEqual(first);
});

test("it leaves an owner-only sender's messages out of the thread, and keeps the rest in order", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  await ctx.owner.act('doorbell.ring', { key: 'ring/1' });

  const read = await ctx.readThread({ ownerOnlySenders: ['garden-bot'] }, null);

  expect(read).toStrictEqual({
    kind: 'messages',
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'sender',
        sender: 'front-door',
        shortID: expect.any(String),
        text: 'Parcel at the door',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
    ],
  });
});
