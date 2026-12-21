import { expect, test } from 'bun:test';
import type { GiveRefusal, GiveRequest } from '@heynixie/files';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { buildDoorbell } from '../test-utils/build-doorbell.ts';
import { buildGarden } from '../test-utils/build-garden.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { pickReceipt } from '../test-utils/pick-receipt.ts';
import { readLogEvents } from '../test-utils/read-log-events.ts';

async function setupTest() {
  const gives: GiveRequest[] = [];
  const giving: { refusal: GiveRefusal | null } = { refusal: null };

  const inbox = conversation({
    giveFiles: (_wired, request) => {
      gives.push(request);

      return Promise.resolve(giving.refusal);
    },
  });

  const testHost = await startTestHost({
    features: [
      inbox.feature,
      buildGarden(inbox.deliverFrom('garden-bot')),
      buildDoorbell(inbox.deliverFrom('front-door')),
    ],
    startMs: 1_800_000_000_000,
  });

  return {
    gives,
    giving,
    store: testHost.store,
    owner: testHost.capability(),

    // As a feature that saved the files would deliver them.
    deliverFiles: (key: string, text: string, files: readonly string[]) =>
      testHost.host.writePorts((wired) =>
        inbox.deliverFrom('garden-bot')(wired, { key, text, files }),
      ),
    readEvents: () => readLogEvents(testHost.store),
    restart: async (projectionVersion: string | null) => {
      const next = conversation();

      const projections = next.feature.projections.map((projection) => ({
        ...projection,
        version: projectionVersion ?? projection.version,
      }));

      const restarted = await testHost.restart([
        { ...next.feature, projections },
        buildGarden(next.deliverFrom('garden-bot')),
        buildDoorbell(next.deliverFrom('front-door')),
      ]);

      return restarted.capability();
    },
  };
}

test('it posts a received item once when its sender repeats the key, and returns the first receipt', async () => {
  const ctx = await setupTest();

  const soil = { key: 'probe/7', text: 'Soil is dry in bed 3', noteID: 'n-1', failAfter: false };

  const first = await ctx.owner.act('garden.send', soil);
  const repeat = await ctx.owner.act('garden.send', soil);
  const read = await ctx.owner.act('conversation.read', {});

  expect({ repeatValue: pickDoneValue(repeat), read }).toStrictEqual({
    repeatValue: pickDoneValue(first),
    read: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [
        { type: 'conversation.message', id: expect.any(String) },
        { type: 'garden.note', id: 'n-1' },
      ],
      value: [
        {
          messageID: expect.any(String),
          atMs: 1_800_000_000_000,
          author: { kind: 'sender', sender: 'garden-bot' },
          state: 'present',
          text: 'Soil is dry in bed 3',
        },
      ],
    },
  });
});

test('it gives each sender its own message when two senders use the same key', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  await ctx.owner.act('doorbell.ring', { key: 'probe/7' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'present',
      text: 'Soil is dry in bed 3',
    },
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'front-door' },
      state: 'present',
      text: 'Parcel at the door',
    },
  ]);
});

test('it leaves no message and no event when the sender throws after delivery in the same transaction', async () => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('garden.send', {
    key: 'probe/8',
    text: 'Shed door open',
    noteID: 'n-2',
    failAfter: true,
  });

  const read = await ctx.owner.act('conversation.read', {});
  const events = await ctx.readEvents();

  const featureEvents = events.filter((event) => !event.kind.startsWith('kernel.'));

  expect({ sent, read, featureEvents }).toStrictEqual({
    sent: { kind: 'failed', actionID: expect.any(String), reason: expect.any(String) },
    read: { kind: 'done', actionID: expect.any(String), sources: [], value: [] },
    featureEvents: [],
  });
});

test('it accepts the retry of a delivery that rolled back', async () => {
  const ctx = await setupTest();

  const item = { key: 'probe/8', text: 'Shed door open', noteID: 'n-2' };

  await ctx.owner.act('garden.send', { ...item, failAfter: true });

  const retried = await ctx.owner.act('garden.send', { ...item, failAfter: false });
  const read = await ctx.owner.act('conversation.read', {});

  const receipt = pickReceipt(pickDoneValue(retried));

  expect({ retried, messages: pickDoneValue(read) }).toStrictEqual({
    retried: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [
        { type: 'garden.note', id: 'n-2' },
        { type: 'conversation.message', id: receipt },
      ],
      value: { kind: 'accepted', receipt },
    },
    messages: [
      {
        messageID: receipt,
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'present',
        text: 'Shed door open',
      },
    ],
  });
});

test.each([
  { key: 'probe/1', text: '  ' },
  { key: '', text: 'Rain tonight' },
])('it fails the sender call and posts nothing for key $key and text $text', async (item) => {
  const ctx = await setupTest();
  const sent = await ctx.owner.act('garden.send', { ...item, noteID: 'n-3', failAfter: false });
  const read = await ctx.owner.act('conversation.read', {});

  expect({ sent, read }).toStrictEqual({
    sent: { kind: 'failed', actionID: expect.any(String), reason: expect.any(String) },
    read: { kind: 'done', actionID: expect.any(String), sources: [], value: [] },
  });
});

test("it gives a delivered message's files to the conversation's thread from the sending feature, and reads them back", async () => {
  const ctx = await setupTest();
  const received = await ctx.deliverFiles('plot/2', '', ['file-1', 'file-2']);
  const read = await ctx.owner.act('conversation.read', {});

  expect({ gives: ctx.gives, read: pickDoneValue(read) }).toStrictEqual({
    gives: [
      {
        fileIDs: ['file-1', 'file-2'],
        threadID: 'conversation',
        message: { type: 'conversation.message', id: pickReceipt(received) },
        from: { kind: 'feature', name: 'garden-bot' },
      },
    ],
    read: [
      {
        messageID: pickReceipt(received),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'present',
        text: '',
        files: ['file-1', 'file-2'],
      },
    ],
  });
});

test('it delivers nothing of a message whose files the sending feature may not hand on', async () => {
  const ctx = await setupTest();

  ctx.giving.refusal = { kind: 'no-file', fileID: 'file-2' };

  const delivering = ctx.deliverFiles('plot/3', 'Two beds', ['file-1', 'file-2']);

  await expect(delivering).toReject();

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([]);
});

test('it delivers nothing of a message that names one file twice', async () => {
  const ctx = await setupTest();

  const delivering = ctx.deliverFiles('plot/4', 'Beds', ['file-1', 'file-1']);

  await expect(delivering).toReject();

  expect(ctx.gives).toStrictEqual([]);
});

test('it posts both items when one sender uses two keys that differ only in a lone surrogate', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: String.fromCodePoint(0xd8_00),
    text: 'Frost on the cold frame',
    noteID: 'n-4',
    failAfter: false,
  });

  await ctx.owner.act('garden.send', {
    key: String.fromCodePoint(0xd8_01),
    text: 'Hose left running',
    noteID: 'n-5',
    failAfter: false,
  });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'present',
      text: 'Frost on the cold frame',
    },
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'present',
      text: 'Hose left running',
    },
  ]);
});

test('it stores a delivery key digest that nobody can compute from the key alone', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-6',
    failAfter: false,
  });

  const events = await ctx.readEvents();

  const received = events.filter((event) => event.kind === 'conversation.received');
  const utf16Key = Buffer.from('probe/7', 'utf16le');

  const plainDigests = [
    new Bun.CryptoHasher('sha256').update('probe/7').digest('hex'),
    new Bun.CryptoHasher('sha256').update(utf16Key).digest('hex'),
  ];

  const keyedDigest = new RegExp(`^(?!${plainDigests.join('|')})[0-9a-f]+$`, 'u');

  expect(received.map((event) => event.clear)).toStrictEqual([
    { sender: 'garden-bot', keyDigest: expect.stringMatching(keyedDigest) },
  ]);
});

test('it delivers a file reference with its caption, and returns both from read', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'chart/1',
    text: 'The rain chart for March',
    noteID: 'n-7',
    failAfter: false,
    file: { file: 'file-1', name: 'rain.png', bytes: 2048, mediaType: 'image/png' },
  });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'present',
      text: 'The rain chart for March',
      file: { file: 'file-1', name: 'rain.png', bytes: 2048, mediaType: 'image/png' },
    },
  ]);
});

test('it delivers a file reference with a blank caption', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'chart/2',
    text: '',
    noteID: 'n-8',
    failAfter: false,
    file: { file: 'file-2', name: 'beds.csv', bytes: 12, mediaType: 'text/csv' },
  });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'present',
      text: '',
      file: { file: 'file-2', name: 'beds.csv', bytes: 12, mediaType: 'text/csv' },
    },
  ]);
});

test('it keeps message text and the name of a delivered file out of the database', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'sentinel-quartz-lantern-7710' });

  await ctx.owner.act('garden.send', {
    key: 'chart/4',
    text: 'sentinel-maple-kettle-3048',
    noteID: 'n-9',
    failAfter: false,
    file: { file: 'file-4', name: 'tally-zq81vx.csv', bytes: 5, mediaType: 'text/csv' },
  });

  const read = await ctx.owner.act('conversation.read', {});

  const stored = Buffer.from(ctx.store.readBytes()).toString('latin1');
  const holdsSender = stored.includes('garden-bot');

  const holdsSealedText =
    /sentinel-quartz-lantern-7710|sentinel-maple-kettle-3048|tally-zq81vx/u.test(stored);

  expect({ messages: pickDoneValue(read), holdsSender, holdsSealedText }).toStrictEqual({
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'sentinel-quartz-lantern-7710',
      },
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'present',
        text: 'sentinel-maple-kettle-3048',
        file: { file: 'file-4', name: 'tally-zq81vx.csv', bytes: 5, mediaType: 'text/csv' },
      },
    ],
    holdsSender: true,
    holdsSealedText: false,
  });
});

test('it returns the first receipt for a repeated key after a restart', async () => {
  const ctx = await setupTest();

  const soil = { key: 'probe/7', text: 'Soil is dry in bed 3', noteID: 'n-10', failAfter: false };

  const first = await ctx.owner.act('garden.send', soil);
  const owner = await ctx.restart(null);
  const retry = await owner.act('garden.send', soil);

  expect(pickDoneValue(retry)).toStrictEqual(pickDoneValue(first));
});

test('it returns the first receipt for a repeated key after the projection is rebuilt', async () => {
  const ctx = await setupTest();

  const soil = { key: 'probe/7', text: 'Soil is dry in bed 3', noteID: 'n-11', failAfter: false };

  const first = await ctx.owner.act('garden.send', soil);

  await ctx.owner.act('conversation.post', { text: 'Morning' });

  const owner = await ctx.restart('rebuild-check');
  const retry = await owner.act('garden.send', soil);
  const read = await owner.act('conversation.read', {});

  expect({ retryValue: pickDoneValue(retry), messages: pickDoneValue(read) }).toStrictEqual({
    retryValue: pickDoneValue(first),
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'present',
        text: 'Soil is dry in bed 3',
      },
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Morning',
      },
    ],
  });
});

test('it returns the first receipt and posts nothing when a sender retries a forgotten delivery', async () => {
  const ctx = await setupTest();

  const soil = { key: 'probe/7', text: 'Soil is dry in bed 3', noteID: 'n-1', failAfter: false };

  const first = await ctx.owner.act('garden.send', soil);

  const receipt = pickReceipt(pickDoneValue(first));

  await ctx.owner.act('conversation.forget', { messageID: receipt });

  const retry = await ctx.owner.act('garden.send', soil);
  const read = await ctx.owner.act('conversation.read', {});

  expect({ retry: pickDoneValue(retry), messages: pickDoneValue(read) }).toStrictEqual({
    retry: { kind: 'accepted', receipt },
    messages: [
      {
        messageID: receipt,
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'forgotten',
      },
    ],
  });
});

test('it forgets a message copied from a source when that source is erased, and keeps unrelated messages', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  await ctx.owner.act('garden.send', {
    key: 'probe/9',
    text: 'Rain tonight',
    noteID: 'n-2',
    failAfter: false,
  });

  await ctx.owner.act('conversation.post', { text: 'Morning' });
  await ctx.owner.act('garden.forget', { noteID: 'n-1' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'forgotten',
    },
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'present',
      text: 'Rain tonight',
    },
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'owner' },
      state: 'present',
      text: 'Morning',
    },
  ]);
});

test('it keeps forgotten placeholders and first receipts after a projection rebuild', async () => {
  const ctx = await setupTest();

  const soil = { key: 'probe/7', text: 'Soil is dry in bed 3', noteID: 'n-1', failAfter: false };

  const first = await ctx.owner.act('garden.send', soil);

  await ctx.owner.act('conversation.post', { text: 'Morning' });
  await ctx.owner.act('garden.forget', { noteID: 'n-1' });

  const owner = await ctx.restart('rebuild-check');
  const retry = await owner.act('garden.send', soil);
  const read = await owner.act('conversation.read', {});

  expect({ retry: pickDoneValue(retry), messages: pickDoneValue(read) }).toStrictEqual({
    retry: pickDoneValue(first),
    messages: [
      {
        messageID: pickReceipt(pickDoneValue(first)),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'forgotten',
      },
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Morning',
      },
    ],
  });
});

test('it forgets a delivered file reference when its source is erased', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.send', {
    key: 'chart/3',
    text: 'The frost chart',
    noteID: 'n-3',
    failAfter: false,
    file: { file: 'file-3', name: 'frost.png', bytes: 99, mediaType: 'image/png' },
  });

  await ctx.owner.act('garden.forget', { noteID: 'n-3' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'forgotten',
    },
  ]);
});

test('it refuses a delivery with neither text nor a file, and posts nothing', async () => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('garden.send', {
    key: 'blank/1',
    text: ' ',
    noteID: 'n-4',
    failAfter: false,
  });

  const read = await ctx.owner.act('conversation.read', {});

  expect({ sent, messages: pickDoneValue(read) }).toStrictEqual({
    sent: { kind: 'failed', actionID: expect.any(String), reason: expect.any(String) },
    messages: [],
  });
});
