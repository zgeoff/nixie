import { expect, test } from 'bun:test';
import { seedDamagedClear, seedDamagedPayload } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { schemas } from '../../ordinary/schemas.ts';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { readLogEvents } from '../../test-utils/read-log-events.ts';
import { startChatHost } from '../../test-utils/start-chat-host.ts';

async function setupTest() {
  const chatHost = await startChatHost();

  return {
    owner: chatHost.owner,
    asking: chatHost.asking,
    openThread: chatHost.openThread,

    // A garden note in the inbox of a thread's agent, which the thread shows and nobody posted.
    sendReading: async (text: string) => {
      const thread = await chatHost.openThread('Watch the beds');
      const sent = await chatHost.sendReading(thread.inboxID, 'n-1', text);

      invariant(sent.kind === 'accepted', `the inbox took no message: ${sent.kind}`);

      return { threadID: thread.threadID, messageID: sent.messageID };
    },
    readMessage: async (
      threadID: ReturnType<typeof schemas.threadIDInput.parse>,
      messageID: string,
    ) => {
      const read = await chatHost.owner.act('conversation.read-thread', { threadID });

      return pickDoneValue(read).messages.find((message) => message.messageID === messageID);
    },
    damageMessage: async () => {
      const events = await readLogEvents(chatHost.store);

      const event = events.findLast((logged) => logged.kind === 'threads.delivered');

      await seedDamagedPayload(chatHost.store, event?.eventID ?? 'missing');
    },
    damageClear: async () => {
      const events = await readLogEvents(chatHost.store);

      const event = events.findLast((logged) => logged.kind === 'threads.delivered');

      await seedDamagedClear(chatHost.store, event?.eventID ?? 'missing');
    },
    readDelivered: () => chatHost.readKindPayloads('threads.delivered'),
    readStoredText: () => Buffer.from(chatHost.store.readBytes()).toString('latin1'),
    description: chatHost.chat.operations['conversation.forget'].description,
    describeForget: (messageID: string) =>
      chatHost.read(chatHost.chat, (tx) =>
        Promise.resolve(
          chatHost.chat.operations['conversation.forget'].describe({ messageID }, tx),
        ),
      ),
  };
}

test('it explains that earlier transcripts can repeat the words', async () => {
  const ctx = await setupTest();

  expect(ctx.description).toInclude(
    'past model requests and transcripts, can still repeat those words',
  );
});

test('#describe shows the words a forget would remove, on a choice labelled Forget', async () => {
  const ctx = await setupTest();
  const posted = await ctx.openThread('My door code is 4417');
  const description = await ctx.describeForget(posted.messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget this message',
    fields: [{ label: 'Message', value: 'My door code is 4417' }],
    approveLabel: 'Forget',
  });
});

test('#describe says the words could not be opened for a damaged message, and leaves the forget to approve', async () => {
  const ctx = await setupTest();
  const posted = await ctx.sendReading('My door code is 4417');

  await ctx.damageMessage();

  const description = await ctx.describeForget(posted.messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget this message',
    fields: [{ label: 'Message', value: 'could not be opened' }],
    approveLabel: 'Forget',
  });
});

test('it reports an unknown message as not found when asked to forget it', async () => {
  const ctx = await setupTest();
  const forgotten = await ctx.owner.act('conversation.forget', { messageID: 'no-such-message' });

  expect(forgotten).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
    sentence: 'There is nothing with that ID to forget.',
  });
});

test('it reports the line of a fresh start as not found, and leaves it in place', async () => {
  const ctx = await setupTest();
  const thread = await ctx.openThread('Morning');

  const threadID = thread.threadID;

  await ctx.owner.act('conversation.start-fresh', { threadID });

  const before = await ctx.owner.act('conversation.read-thread', { threadID });

  const messages = pickDoneValue(before).messages;
  const line = messages.find((message) => message.state === 'fresh-start');

  const forgotten = await ctx.owner.act('conversation.forget', {
    messageID: line?.messageID ?? 'missing',
  });

  const after = await ctx.owner.act('conversation.read-thread', { threadID });

  expect({ forgotten, after: pickDoneValue(after).messages }).toStrictEqual({
    forgotten: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'not-found' },
      sentence: 'There is nothing with that ID to forget.',
    },
    after: messages,
  });

  expect(messages).toHaveLength(2);
});

test('it forgets a damaged message', async () => {
  const ctx = await setupTest();
  const posted = await ctx.sendReading('My door code is 4417');

  await ctx.damageClear();

  const forgotten = await ctx.owner.act('conversation.forget', {
    messageID: posted.messageID,
  });

  expect(pickDoneValue(forgotten)).toStrictEqual({
    kind: 'forgotten',
  });
});

test('it keeps a forgotten message of a feature in place with no text, and erases its event', async () => {
  const ctx = await setupTest();
  const sent = await ctx.sendReading('Soil is dry in bed 3');
  const before = await ctx.readMessage(sent.threadID, sent.messageID);
  const forgotten = await ctx.owner.act('conversation.forget', { messageID: sent.messageID });
  const after = await ctx.readMessage(sent.threadID, sent.messageID);
  const delivered = await ctx.readDelivered();

  invariant(before !== undefined, 'the thread shows the message');

  expect({ forgotten, after, payload: delivered.at(-1) }).toStrictEqual({
    forgotten: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: { kind: 'forgotten' },
      changed: expect.any(String),
    },
    after: { ...before, text: null },
    payload: { kind: 'erased', erasedAtMs: 1_800_000_000_000, why: 'forget' },
  });

  expect(before.text).toBe('Soil is dry in bed 3');
});

test('it removes the text, zone and written time from the message and keeps no plaintext in the store', async () => {
  const ctx = await setupTest();

  const opened = await ctx.owner.act('conversation.create-thread', {
    message: 'marker-copper-teapot-5821',
    zone: 'Marker/Copper_Teapot',
    writtenAtMs: 1_799_999_123_457,
  });

  const posted = pickDoneValue(opened);

  await ctx.owner.act('conversation.forget', { messageID: posted.messageID });

  const message = await ctx.readMessage(
    schemas.threadIDInput.parse(posted.threadID),
    posted.messageID,
  );

  expect(message).toMatchObject({ author: { kind: 'user' }, text: null });
  expect(message).not.toContainAnyKeys(['zone', 'writtenAtMs']);

  const stored = ctx.readStoredText();

  expect({
    holdsKind: stored.includes('conversation.message-posted'),
    holdsText: stored.includes('marker-copper-teapot-5821'),
    holdsZone: stored.includes('Marker/Copper_Teapot'),
    holdsWrittenTime: stored.includes('1799999123457'),
  }).toStrictEqual({
    holdsKind: true,
    holdsText: false,
    holdsZone: false,
    holdsWrittenTime: false,
  });
});

test('it keeps none of the words of a message in the Activity of its forget', async () => {
  const ctx = await setupTest();
  const posted = await ctx.openThread('The plum order is late.');

  await ctx.owner.act('conversation.forget', { messageID: posted.messageID });

  const activity = await ctx.owner.act('kernel.activity', {});

  const record = pickDoneValue(activity).records.find(
    (listed) => listed.operation === 'conversation.forget',
  );

  expect(record?.summary).toStrictEqual({
    sentence: 'Forget this message',
    fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
  });
});

test('it reports a message forgotten twice as already forgotten', async () => {
  const ctx = await setupTest();
  const posted = await ctx.openThread('Morning');

  const messageID = posted.messageID;

  await ctx.owner.act('conversation.forget', { messageID });

  const again = await ctx.owner.act('conversation.forget', { messageID });

  expect(again).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'already-forgotten' },
    sentence: 'It is forgotten already.',
  });
});

test('it leaves open the card of a held forget once the message is forgotten another way', async () => {
  const ctx = await setupTest();
  const posted = await ctx.openThread('Morning');

  const messageID = posted.messageID;

  ctx.asking.operation = 'conversation.forget';

  const held = await ctx.owner.act('conversation.forget', { messageID });

  ctx.asking.operation = null;

  await ctx.owner.act('conversation.forget', { messageID });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect({ held: held.kind, open: pickDoneValue(open) }).toStrictEqual({
    held: 'asked',
    open: [expect.anything()],
  });
});

test('it asks nobody about a forget of a message that is gone', async () => {
  const ctx = await setupTest();

  ctx.asking.operation = 'conversation.forget';

  const refused = await ctx.owner.act('conversation.forget', { messageID: 'no-such-message' });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
    sentence: 'There is nothing with that ID to forget.',
  });
});

test('it leaves open the card of a held forget of a damaged message once the message is forgotten', async () => {
  const ctx = await setupTest();
  const posted = await ctx.sendReading('Morning');

  const messageID = posted.messageID;

  await ctx.damageClear();

  ctx.asking.operation = 'conversation.forget';

  const held = await ctx.owner.act('conversation.forget', { messageID });

  ctx.asking.operation = null;

  await ctx.owner.act('conversation.forget', { messageID });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect({ held: held.kind, open: pickDoneValue(open) }).toStrictEqual({
    held: 'asked',
    open: [expect.anything()],
  });
});
