import { expect, test } from 'bun:test';
import { z } from 'zod';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { startChatHost } from '../../test-utils/start-chat-host.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';

interface PostInput {
  readonly text: string;
  readonly pasted?: {
    readonly start: number;
    readonly end: number;
    readonly source: 'pasted' | 'dropped';
  }[];
  readonly files?: string[];
}

async function setupTest() {
  const chatHost = await startChatHost();

  return {
    gives: chatHost.gives,
    giving: chatHost.giving,
    owner: chatHost.owner,
    helper: chatHost.helper,
    restart: chatHost.restart,

    // The value of each message the thread was sent, as the log keeps it.
    readPosted: async () => {
      const payloads = await chatHost.readKindPayloads('threads.delivered');

      return payloads.map((payload) =>
        payload.kind === 'present' ? payload.payload['value'] : null,
      );
    },
    describePost: (input: PostInput) =>
      chatHost.read(chatHost.chat, (tx) =>
        Promise.resolve(chatHost.chat.operations['conversation.post'].describe(input, tx)),
      ),
  };
}

test('it returns a posted message from read, authored by the actor who posted it', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Morning' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'owner' },
      state: 'present',
      text: 'Morning',
    },
  ]);
});

test("it gives a posted message's files to the conversation's thread, as the poster", async () => {
  const ctx = await setupTest();

  const posted = await ctx.owner.act('conversation.post', {
    text: 'the pond at dawn',
    files: ['file-1', 'file-2'],
  });

  expect(ctx.gives).toStrictEqual([
    {
      schema: z.toJSONSchema(CHAT_MESSAGE_TYPES.posted.value),
      value: { text: 'the pond at dawn', fileIDs: ['file-1', 'file-2'] },
      threadID: 'conversation',
      message: { type: 'threads.message', id: pickDoneValue(posted).messageID },
      from: {
        kind: 'action',
        action: expect.objectContaining({ actor: { id: 'owner', label: 'Owner' }, cause: [] }),
      },
    },
  ]);
});

test('it keeps the zone and the written time of a message beside its words', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', {
    text: 'Prune the figs',
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });

  const stored = await ctx.readPosted();

  expect(stored).toStrictEqual([
    { text: 'Prune the figs', zone: 'Europe/Lisbon', writtenAtMs: 1_799_999_000_000 },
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
    issues: [
      {
        code: 'custom',
        path: ['text'],
        message: 'set text to the words of the message',
        isOwnMessage: true,
      },
    ],
  });
});

test('it posts a file with no words', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: '', files: ['file-1'] });

  const stored = await ctx.readPosted();

  expect(stored).toStrictEqual([{ text: '', fileIDs: ['file-1'] }]);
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
      issues: [
        { code: 'custom', path: ['files'], message: 'name each file once', isOwnMessage: true },
      ],
    },
    gives: [],
  });
});

test.each([
  ['an empty zone', ''],
  ['a blank zone', '  '],
  ['a zone of 101 characters', 'z'.repeat(101)],
])('it refuses %s, and posts nothing', async (_case, zone) => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'Prune the figs', zone });
  const stored = await ctx.readPosted();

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

test('#describe shows the file alone of a post with no words', async () => {
  const ctx = await setupTest();
  const description = await ctx.describePost({ text: '', files: ['file-1'] });

  expect(description).toMatchObject({
    fields: [{ label: 'File', file: { type: 'files.file', id: 'file-1' } }],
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

test('it answers the repeat of a post under its key with the first message, also after a restart, and posts nothing', async () => {
  const ctx = await setupTest();

  const input = { text: 'Seeds arrive Monday' };

  const first = await ctx.owner.act('conversation.post', input, { once: 'tablet/k-1' });
  const owner = await ctx.restart();
  const retry = await owner.act('conversation.post', input, { once: 'tablet/k-1' });
  const read = await owner.act('conversation.read', {});

  expect({ retry, count: pickDoneValue(read).length }).toStrictEqual({ retry: first, count: 1 });
});

test('it answers the repeat of a post whose file has gone since with the first message', async () => {
  const ctx = await setupTest();

  const input = { text: 'the pond at dawn', files: ['file-1'] };

  const first = await ctx.owner.act('conversation.post', input, { once: 'tablet/k-1' });

  ctx.giving.refusal = { kind: 'no-file', fileID: 'file-1' };

  const retry = await ctx.owner.act('conversation.post', input, { once: 'tablet/k-1' });

  expect(retry).toStrictEqual(first);
});

test('it posts the same words from another actor under another key as a message of their own', async () => {
  const ctx = await setupTest();

  const input = { text: 'Water the beans' };

  await ctx.owner.act('conversation.post', input, { once: 'tablet/k-1' });
  await ctx.helper.act('conversation.post', input, { once: 'phone/k-1' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read).map((message) => message.author)).toStrictEqual([
    { kind: 'actor', actorID: 'owner' },
    { kind: 'actor', actorID: 'helper' },
  ]);
});

test('it posts nothing for a repeat of a forgotten message', async () => {
  const ctx = await setupTest();

  const input = { text: 'Gate code 2291' };

  const first = await ctx.owner.act('conversation.post', input, { once: 'tablet/k-9' });

  await ctx.owner.act('conversation.forget', { messageID: pickDoneValue(first).messageID });
  await ctx.owner.act('conversation.post', input, { once: 'tablet/k-9' });

  const read = await ctx.owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: pickDoneValue(first).messageID,
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'owner' },
      state: 'forgotten',
    },
  ]);
});

test('it keeps which parts of a message you pasted or dropped', async () => {
  const ctx = await setupTest();

  const pasted = [
    { start: 4, end: 9, source: 'pasted' as const },
    { start: 9, end: 15, source: 'dropped' as const },
  ];

  await ctx.owner.act('conversation.post', { text: 'Sow beans, kale', pasted });

  const posted = await ctx.readPosted();

  expect(posted).toStrictEqual([expect.objectContaining({ text: 'Sow beans, kale', pasted })]);
});

test.each([
  ['past the end of the text', [{ start: 4, end: 16 }]],
  ['with nothing in it', [{ start: 4, end: 4 }]],
  ['that ends before it starts', [{ start: 9, end: 4 }]],
  [
    'that shares a part with the one before it',
    [
      { start: 0, end: 5 },
      { start: 4, end: 9 },
    ],
  ],
  [
    'that comes before the one before it',
    [
      { start: 9, end: 12 },
      { start: 0, end: 4 },
    ],
  ],
])('it posts all of the text as typed for a pasted part %s', async (_case, spans) => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', {
    text: 'Sow beans, kale',
    pasted: spans.map((span) => ({ ...span, source: 'pasted' as const })),
  });

  const posted = await ctx.readPosted();

  expect(posted).toStrictEqual([{ text: 'Sow beans, kale' }]);
});

test('it drops the pasted parts of a file with no words', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', {
    text: '',
    pasted: [{ start: 0, end: 3, source: 'pasted' }],
    files: ['file-1'],
  });

  const posted = await ctx.readPosted();

  expect(posted).toStrictEqual([{ text: '', fileIDs: ['file-1'] }]);
});

// A flower counts as two here, as it does in the browser that measured the part.
test('it places a pasted part by the same count that the browser uses', async () => {
  const ctx = await setupTest();

  const pasted = [{ start: 2, end: 6, source: 'pasted' as const }];

  await ctx.owner.act('conversation.post', { text: '\u{1F33B}kale', pasted });

  const posted = await ctx.readPosted();

  expect(posted).toStrictEqual([{ text: '\u{1F33B}kale', pasted }]);
});
