import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { readLogEvents } from '../test-utils/read-log-events.ts';
import { startChatHost } from '../test-utils/start-chat-host.ts';

async function setupTest() {
  const chatHost = await startChatHost();
  const thread = await chatHost.openThread('Open the shed.');

  return {
    ...chatHost,
    thread,
    target: { threadID: thread.threadID, membershipVersion: 1 },
    readMessages: async (owner = chatHost.owner) => {
      const read = await owner.act('conversation.read-thread', { threadID: thread.threadID });

      return pickDoneValue(read).messages;
    },
    damageOpening: async () => {
      const events = await readLogEvents(chatHost.store);

      const event = events.find((logged) => logged.kind === 'conversation.message-posted');

      await seedDamagedPayload(chatHost.store, event?.eventID ?? 'missing');
    },
  };
}

test.each([
  ['no-file', 'Attach a file you can open or send the message without it.'],
  ['too-many-files', 'Remove some attachments and send the message again.'],
] as const)(
  'it posts nothing when a file is refused as %s, and says why',
  async (kind, sentence) => {
    const ctx = await setupTest();

    ctx.giving.refusal = { kind, fileID: 'file-2' };

    const sent = await ctx.owner.act('conversation.send', {
      ...ctx.target,
      message: 'the pond at dawn',
      files: ['file-1', 'file-2'],
    });

    const messages = await ctx.readMessages();

    expect({ sent, count: messages.length }).toStrictEqual({
      sent: {
        kind: 'refused',
        actionID: expect.any(String),
        refusal: { kind, fileID: 'file-2' },
        sentence,
      },
      count: 1,
    });
  },
);

test.each(['', '   '])('it refuses to send the blank text %p', async (message) => {
  const ctx = await setupTest();
  const sent = await ctx.owner.act('conversation.send', { ...ctx.target, message });

  expect(sent).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['message'], message: 'write a message or attach a file' }],
  });
});

test('it sends a file with no words', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.send', { ...ctx.target, message: '', files: ['file-1'] });

  const messages = await ctx.readMessages();

  expect(messages.at(-1)).toMatchObject({ text: '', fileIDs: ['file-1'] });
});

test("it gives a message's files to the inbox of the agent, as the poster", async () => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('conversation.send', {
    ...ctx.target,
    message: 'the pond at dawn',
    files: ['file-1', 'file-2'],
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });

  const messages = await ctx.readMessages();

  expect({ given: ctx.gives.at(-1), message: messages.at(-1) }).toMatchObject({
    given: {
      value: { text: 'the pond at dawn', fileIDs: ['file-1', 'file-2'] },
      threadID: ctx.thread.inboxID,
      message: { type: 'conversation.message', id: pickDoneValue(sent).messageID },
      from: { kind: 'action', action: { actor: { id: 'owner', label: 'Owner' } } },
    },
    message: {
      text: 'the pond at dawn',
      fileIDs: ['file-1', 'file-2'],
      zone: 'Europe/Lisbon',
      writtenAtMs: 1_799_999_000_000,
    },
  });
});

test('it refuses a message that names one file twice, and gives nothing', async () => {
  const ctx = await setupTest();

  const givenBefore = ctx.gives.length;

  const sent = await ctx.owner.act('conversation.send', {
    ...ctx.target,
    message: 'the robin again',
    files: ['file-1', 'file-1'],
  });

  expect(sent).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['files'], message: 'name each file once' }],
  });

  expect(ctx.gives).toHaveLength(givenBefore);
});

test.each([
  ['an empty zone', ''],
  ['a blank zone', '  '],
  ['a zone of 101 characters', 'z'.repeat(101)],
])('it refuses %s, and posts nothing', async (_case, zone) => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('conversation.send', {
    ...ctx.target,
    message: 'Prune the figs',
    zone,
  });

  const messages = await ctx.readMessages();

  expect({ sent, count: messages.length }).toMatchObject({
    sent: {
      kind: 'invalid',
      issues: [
        {
          path: ['zone'],
          message:
            'set zone to a time zone name of 100 characters at most, such as Europe/Lisbon, or leave it out',
        },
      ],
    },
    count: 1,
  });
});

test('it takes a zone of 100 characters', async () => {
  const ctx = await setupTest();

  const zone = 'z'.repeat(100);

  await ctx.owner.act('conversation.send', { ...ctx.target, message: 'Prune the figs', zone });

  const messages = await ctx.readMessages();

  expect(messages.at(-1)).toMatchObject({ text: 'Prune the figs', zone });
});

test('#describe shows the words and a file line for each file that a message holds', async () => {
  const ctx = await setupTest();

  const description = await ctx.read(ctx.chat, (tx) =>
    Promise.resolve(
      ctx.chat.operations['conversation.send'].describe(
        { ...ctx.target, message: 'Ripe?', files: ['file-1', 'file-2'] },
        tx,
      ),
    ),
  );

  expect(description).toStrictEqual({
    sentence: 'Post to a thread',
    fields: [
      { label: 'Message', value: 'Ripe?' },
      { label: 'File', file: { type: 'files.file', id: 'file-1' } },
      { label: 'File', file: { type: 'files.file', id: 'file-2' } },
    ],
    approveLabel: 'Post',
  });
});

test('it answers the repeat of a message under its key with the first one after a restart, and posts nothing', async () => {
  const ctx = await setupTest();

  const input = { ...ctx.target, message: 'Seeds arrive Monday' };

  const first = await ctx.owner.act('conversation.send', input, { once: 'tablet/k-1' });
  const owner = await ctx.restart();
  const retry = await owner.act('conversation.send', input, { once: 'tablet/k-1' });
  const messages = await ctx.readMessages(owner);

  expect({ retry, count: messages.length }).toStrictEqual({ retry: first, count: 2 });
});

test('it answers the repeat of a message whose file has gone since with the first one', async () => {
  const ctx = await setupTest();

  const input = { ...ctx.target, message: 'the pond at dawn', files: ['file-1'] };

  const first = await ctx.owner.act('conversation.send', input, { once: 'tablet/k-1' });

  ctx.giving.refusal = { kind: 'no-file', fileID: 'file-1' };

  const retry = await ctx.owner.act('conversation.send', input, { once: 'tablet/k-1' });

  expect(retry).toStrictEqual(first);
});

test('it posts nothing for a repeat of a forgotten message', async () => {
  const ctx = await setupTest();

  const input = { ...ctx.target, message: 'Gate code 2291' };

  const first = await ctx.owner.act('conversation.send', input, { once: 'tablet/k-9' });

  const messageID = pickDoneValue(first).messageID;

  await ctx.owner.act('conversation.forget', { messageID });
  await ctx.owner.act('conversation.send', input, { once: 'tablet/k-9' });

  const messages = await ctx.readMessages();

  expect(messages.slice(1)).toMatchObject([{ messageID, text: null }]);
});

test('it refuses a message from an actor that is neither you nor an agent', async () => {
  const ctx = await setupTest();
  const sent = await ctx.helper.act('conversation.send', { ...ctx.target, message: 'Hello' });

  expect(sent).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-author' } });
});

test('it reads the newest page, then the page before it, each oldest first', async () => {
  const ctx = await setupTest();

  for (let number = 1; number <= 51; number += 1) {
    await ctx.owner.act('conversation.send', {
      ...ctx.target,
      message: `Check shelf ${String(number)}.`,
    });
  }

  const threadID = ctx.thread.threadID;

  const newestRead = await ctx.owner.act('conversation.read-thread', { threadID });

  const newest = pickDoneValue(newestRead);

  const earlierRead = await ctx.owner.act('conversation.read-thread', {
    threadID,
    beforeMessageID: newest.next ?? 'none',
  });

  const earlier = pickDoneValue(earlierRead);

  expect({
    count: newest.messages.length,
    first: newest.messages[0]?.text,
    last: newest.messages.at(-1)?.text,
    earlier: earlier.messages.map((message) => message.text),
    next: earlier.next,
  }).toStrictEqual({
    count: 50,
    first: 'Check shelf 2.',
    last: 'Check shelf 51.',
    earlier: ['Open the shed.', 'Check shelf 1.'],
    next: null,
  });
});

test('it reads a message whose sealed text is damaged with no words, and keeps the one after it', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.send', { ...ctx.target, message: 'Lunch at one' });
  await ctx.damageOpening();

  const messages = await ctx.readMessages();

  expect(messages).toMatchObject([
    { messageID: ctx.thread.messageID, text: null },
    { text: 'Lunch at one' },
  ]);
});

test('it shows a message of a feature under the name of that feature', async () => {
  const ctx = await setupTest();

  await ctx.sendReading(ctx.thread.inboxID, 'n-1', 'Soil is dry in bed 3');

  const messages = await ctx.readMessages();

  expect(messages.at(-1)).toMatchObject({
    author: { kind: 'feature', feature: 'garden' },
    text: 'Soil is dry in bed 3',
  });
});
