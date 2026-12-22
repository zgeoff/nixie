import { expect, test } from 'bun:test';
import type { GiveRefusal, GiveRequest } from '@heynixie/files';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';

interface PostInput {
  readonly text: string;
  readonly files?: string[];
}

async function setupTest() {
  const gives: GiveRequest[] = [];
  const giving: { refusal: GiveRefusal | null } = { refusal: null };

  const inbox = conversation({
    giveFiles: (_wired, request) => {
      gives.push(request);

      return Promise.resolve(giving.refusal);
    },
  });

  const helper = { id: 'helper', label: 'Helper' };

  const testHost = await startTestHost({
    features: [inbox.feature],
    actors: [{ id: 'owner', label: 'Owner' }, helper],
    startMs: 1_800_000_000_000,
  });

  return {
    readPostedPayloads: () => testHost.readKindPayloads('conversation.posted'),
    readThread: () =>
      testHost.write(inbox.feature, (tx) =>
        inbox
          .thread(testHost.host.capability(helper, ['conversation.post']))
          .read(tx.wired, null, 10),
      ),
    gives,
    giving,
    owner: testHost.capability(),
    helper: testHost.host.capability(helper, ['conversation.post']),
    restart: async () => {
      const restarted = await testHost.restart([conversation().feature]);

      return restarted.capability();
    },
    describePost: (input: PostInput) =>
      testHost.read(inbox.feature, (tx) =>
        Promise.resolve(inbox.feature.operations['conversation.post'].describe(input, tx)),
      ),
  };
}

test('it returns a posted message from read, authored by the actor who posted it', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Morning' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'conversation.message', id: expect.any(String) }],
    value: [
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

test("it gives a posted message's files to the conversation's thread, as the poster", async () => {
  const ctx = await setupTest();

  const posted = await ctx.owner.act('conversation.post', {
    text: 'the pond at dawn',
    files: ['file-1', 'file-2'],
  });

  expect(ctx.gives).toStrictEqual([
    {
      fileIDs: ['file-1', 'file-2'],
      threadID: 'conversation',
      message: { type: 'conversation.message', id: pickDoneValue(posted).messageID },
      from: { kind: 'action', action: { actor: { id: 'owner', label: 'Owner' }, cause: [] } },
    },
  ]);
});

test('it reads back the files a posted message holds', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'the pond at dawn', files: ['file-1'] });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'owner' },
      state: 'present',
      text: 'the pond at dawn',
      files: ['file-1'],
    },
  ]);
});

test.each([
  [
    'no-file',
    'The message holds a file you can no longer open. Post it without that file, or upload the file again.',
  ],
  ['too-many-files', 'The message holds more files of one kind than a message takes.'],
] as const)(
  'it posts nothing when a file is refused as %s, and says why',
  async (kind, sentence) => {
    const ctx = await setupTest();

    ctx.giving.refusal = { kind, fileID: 'file-2' };

    const posted = await ctx.owner.act('conversation.post', {
      text: 'the pond at dawn',
      files: ['file-1', 'file-2'],
    });

    const read = await ctx.owner.act('conversation.read', {});

    expect({ posted, count: pickDoneValue(read).length }).toStrictEqual({
      posted: {
        kind: 'refused',
        actionID: expect.any(String),
        refusal: { kind, fileID: 'file-2' },
        sentence,
      },
      count: 0,
    });
  },
);

test.each(['', '   '])('it refuses to post the blank text %p', async (text) => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text });

  expect(posted).toStrictEqual({
    kind: 'invalid',
    issues: [{ code: 'custom', path: ['text'], message: 'set text to the words of the message' }],
  });
});

test('it refuses a post that names one file twice, and gives nothing', async () => {
  const ctx = await setupTest();

  const posted = await ctx.owner.act('conversation.post', {
    text: 'the robin again',
    files: ['file-1', 'file-1'],
  });

  expect({ posted, gives: ctx.gives }).toStrictEqual({
    posted: {
      kind: 'invalid',
      issues: [{ code: 'custom', path: ['files'], message: 'name each file once' }],
    },
    gives: [],
  });
});

test('it stores the zone and the written time of a message beside its words', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', {
    text: 'Prune the figs',
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });

  const stored = await ctx.readPostedPayloads();

  expect(stored).toStrictEqual([
    {
      kind: 'present',
      payload: { text: 'Prune the figs', zone: 'Europe/Lisbon', writtenAtMs: 1_799_999_000_000 },
    },
  ]);
});

test('it gives the loop a message with a zone and a written time as it gets one without', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Prune the figs' });

  await ctx.owner.act('conversation.post', {
    text: 'Prune the vines',
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });

  const thread = await ctx.readThread();

  expect(thread).toStrictEqual({
    kind: 'messages',
    messages: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'owner',
        shortID: expect.any(String),
        text: 'Prune the figs',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        from: 'owner',
        shortID: expect.any(String),
        text: 'Prune the vines',
        source: { type: 'conversation.message', id: expect.any(String) },
      },
    ],
  });
});

test.each([
  ['an empty zone', ''],
  ['a blank zone', '  '],
  ['a zone of 101 characters', 'z'.repeat(101)],
])('it refuses %s, and posts nothing', async (_case, zone) => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'Prune the figs', zone });
  const stored = await ctx.readPostedPayloads();

  expect({ posted, stored }).toStrictEqual({
    posted: {
      kind: 'invalid',
      issues: [
        expect.objectContaining({
          path: ['zone'],
          message:
            'set zone to a time zone name of 100 characters at most, such as Europe/Lisbon, or leave it out',
        }),
      ],
    },
    stored: [],
  });
});

test('it takes a zone of 100 characters', async () => {
  const ctx = await setupTest();

  const posted = await ctx.owner.act('conversation.post', {
    text: 'Prune the figs',
    zone: 'z'.repeat(100),
  });

  expect(pickDoneValue(posted)).toStrictEqual({ messageID: expect.any(String) });
});

test('it answers a repeated key with the first message when only the written time and the zone differ, and keeps the first ones', async () => {
  const ctx = await setupTest();

  const first = await ctx.owner.act('conversation.post', {
    text: 'Prune the figs',
    key: 'k-6',
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });

  const retry = await ctx.owner.act('conversation.post', {
    text: 'Prune the figs',
    key: 'k-6',
    zone: 'Asia/Tokyo',
    writtenAtMs: 1_799_999_500_000,
  });

  const stored = await ctx.readPostedPayloads();

  expect({ retry: pickDoneValue(retry), stored }).toStrictEqual({
    retry: { messageID: pickDoneValue(first).messageID, repeat: 'same-text' },
    stored: [
      {
        kind: 'present',
        payload: { text: 'Prune the figs', zone: 'Europe/Lisbon', writtenAtMs: 1_799_999_000_000 },
      },
    ],
  });
});

test('it posts nothing for a key reused with other words, and says so', async () => {
  const ctx = await setupTest();
  const first = await ctx.owner.act('conversation.post', { text: 'Water the beans', key: 'k-1' });
  const reused = await ctx.owner.act('conversation.post', { text: 'Water the peas', key: 'k-1' });
  const read = await ctx.owner.act('conversation.read', {});

  expect({ reused: pickDoneValue(reused), count: pickDoneValue(read).length }).toStrictEqual({
    reused: { messageID: pickDoneValue(first).messageID, repeat: 'other-text' },
    count: 1,
  });
});

test('it posts nothing for a key reused with the same words and other files, and says so', async () => {
  const ctx = await setupTest();

  const first = await ctx.owner.act('conversation.post', {
    text: 'the hedge in May',
    key: 'k-5',
    files: ['file-1'],
  });

  const reused = await ctx.owner.act('conversation.post', {
    text: 'the hedge in May',
    key: 'k-5',
    files: ['file-2'],
  });

  expect(pickDoneValue(reused)).toStrictEqual({
    messageID: pickDoneValue(first).messageID,
    repeat: 'other-text',
  });
});

test('it answers a repeated key with the same words with the first message, and posts nothing', async () => {
  const ctx = await setupTest();

  const first = await ctx.owner.act('conversation.post', {
    text: 'Seeds arrive Monday',
    key: 'k-2',
  });

  const retry = await ctx.owner.act('conversation.post', {
    text: 'Seeds arrive Monday',
    key: 'k-2',
  });

  const read = await ctx.owner.act('conversation.read', {});

  expect({ retry: pickDoneValue(retry), count: pickDoneValue(read).length }).toStrictEqual({
    retry: { messageID: pickDoneValue(first).messageID, repeat: 'same-text' },
    count: 1,
  });
});

test('it gives each actor its own message when two actors post with the same key', async () => {
  const ctx = await setupTest();
  const mine = await ctx.owner.act('conversation.post', { text: 'Water the beans', key: 'k-3' });
  const theirs = await ctx.helper.act('conversation.post', { text: 'Water the beans', key: 'k-3' });
  const read = await ctx.owner.act('conversation.read', {});

  const theirsValue = pickDoneValue(theirs);
  const anotherID: unknown = expect.not.stringMatching(pickDoneValue(mine).messageID);

  expect({ theirsValue, messages: pickDoneValue(read) }).toStrictEqual<unknown>({
    theirsValue: { messageID: anotherID },
    messages: [
      {
        messageID: pickDoneValue(mine).messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Water the beans',
      },
      {
        messageID: theirsValue.messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'helper' },
        state: 'present',
        text: 'Water the beans',
      },
    ],
  });
});

test('it posts a keyed message once across a restart, and answers the repeat with the first message', async () => {
  const ctx = await setupTest();

  const first = await ctx.owner.act('conversation.post', {
    text: 'Seeds arrive Monday',
    key: 'k-5',
  });

  const owner = await ctx.restart();
  const retry = await owner.act('conversation.post', { text: 'Seeds arrive Monday', key: 'k-5' });
  const read = await owner.act('conversation.read', {});

  const firstID = pickDoneValue(first).messageID;

  expect({ retry: pickDoneValue(retry), messages: pickDoneValue(read) }).toStrictEqual({
    retry: { messageID: firstID, repeat: 'same-text' },
    messages: [
      {
        messageID: firstID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Seeds arrive Monday',
      },
    ],
  });
});

test('#describe shows the words a post would add, on a choice labelled Post', async () => {
  const ctx = await setupTest();
  const description = await ctx.describePost({ text: 'Water the beans' });

  expect(description).toStrictEqual({
    sentence: 'Post a message in the conversation',
    fields: [{ label: 'Message', value: 'Water the beans' }],
    approveLabel: 'Post',
  });
});

test('#describe shows a file line for each file a post holds, which the card names', async () => {
  const ctx = await setupTest();
  const description = await ctx.describePost({ text: 'Ripe?', files: ['file-1', 'file-2'] });

  expect(description.fields).toStrictEqual([
    { label: 'Message', value: 'Ripe?' },
    { label: 'File', file: { type: 'files.file', id: 'file-1' } },
    { label: 'File', file: { type: 'files.file', id: 'file-2' } },
  ]);
});

test('it answers the repeat of a forgotten keyed message with the first message, and posts nothing', async () => {
  const ctx = await setupTest();
  const first = await ctx.owner.act('conversation.post', { text: 'Gate code 2291', key: 'k-9' });

  const firstID = pickDoneValue(first).messageID;

  await ctx.owner.act('conversation.forget', { messageID: firstID });

  const retry = await ctx.owner.act('conversation.post', { text: 'Gate code 2291', key: 'k-9' });
  const read = await ctx.owner.act('conversation.read', {});

  expect({ retry: pickDoneValue(retry), messages: pickDoneValue(read) }).toStrictEqual({
    retry: { messageID: firstID, repeat: 'same-text' },
    messages: [
      {
        messageID: firstID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'forgotten',
      },
    ],
  });
});
