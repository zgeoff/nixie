import { expect, test } from 'bun:test';
import { seedDamagedClear, seedDamagedPayload } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { schemas } from '../../ordinary/schemas.ts';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { readLogEvents } from '../../test-utils/read-log-events.ts';
import { startChatHost } from '../../test-utils/start-chat-host.ts';

async function setupTest() {
  const chatHost = await startChatHost();

  return {
    owner: chatHost.owner,
    asking: chatHost.asking,
    restart: chatHost.restart,
    sendReading: async (noteID: string, text: string) => {
      const sent = await chatHost.sendReading(noteID, text);

      invariant(sent.kind === 'accepted', `the conversation took no message: ${sent.kind}`);

      return sent;
    },
    damageMessage: async () => {
      const events = await readLogEvents(chatHost.store);

      const event = events.find((logged) => logged.kind === 'threads.delivered');

      await seedDamagedPayload(chatHost.store, event?.eventID ?? 'missing');
    },
    damageClear: async () => {
      const events = await readLogEvents(chatHost.store);

      const event = events.find((logged) => logged.kind === 'threads.delivered');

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
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });
  const description = await ctx.describeForget(pickDoneValue(posted).messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget this message',
    fields: [{ label: 'Message', value: 'My door code is 4417' }],
    approveLabel: 'Forget',
  });
});

test('#describe says the words could not be opened for a damaged message, and leaves the forget to approve', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });

  await ctx.damageMessage();

  const description = await ctx.describeForget(pickDoneValue(posted).messageID);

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

  await ctx.owner.act('conversation.start-fresh', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
  });

  const before = await ctx.owner.act('conversation.read', {});

  const messageID = pickDoneValue(before)[0]?.messageID ?? 'missing';

  const forgotten = await ctx.owner.act('conversation.forget', { messageID });
  const after = await ctx.owner.act('conversation.read', {});
  const erased = await ctx.owner.act('conversation.read', { forgotten: true });

  expect({
    forgotten,
    messages: pickDoneValue(after),
    erased: pickDoneValue(erased),
  }).toStrictEqual({
    forgotten: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'not-found' },
      sentence: 'There is nothing with that ID to forget.',
    },
    messages: [
      {
        messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'conversation' },
        state: 'fresh-start',
      },
    ],
    erased: [],
  });
});

test('it forgets a damaged message', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });

  await ctx.damageClear();

  const forgotten = await ctx.owner.act('conversation.forget', {
    messageID: pickDoneValue(posted).messageID,
  });

  expect(pickDoneValue(forgotten)).toStrictEqual({
    kind: 'forgotten',
  });
});

test('it keeps a forgotten message in place with no text, and erases its event', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });

  const messageID = pickDoneValue(posted).messageID;

  const forgotten = await ctx.owner.act('conversation.forget', { messageID });
  const read = await ctx.owner.act('conversation.read', {});
  const [payload] = await ctx.readDelivered();

  expect({ forgotten, messages: pickDoneValue(read), payload }).toStrictEqual({
    forgotten: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: { kind: 'forgotten' },
      changed: expect.any(String),
    },
    messages: [
      {
        messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'forgotten',
      },
    ],
    payload: { kind: 'erased', erasedAtMs: 1_800_000_000_000, why: 'forget' },
  });
});

test('it removes the text, zone and written time from the message and keeps no plaintext in the store', async () => {
  const ctx = await setupTest();

  const posted = await ctx.owner.act('conversation.post', {
    text: 'marker-copper-teapot-5821',
    zone: 'Marker/Copper_Teapot',
    writtenAtMs: 1_799_999_123_457,
  });

  await ctx.owner.act('conversation.forget', { messageID: pickDoneValue(posted).messageID });

  const [delivered] = await ctx.readDelivered();
  const messages = await ctx.owner.act('conversation.read', {});

  expect(delivered?.kind).toBe('erased');

  expect(pickDoneValue(messages)).toStrictEqual([
    {
      messageID: pickDoneValue(posted).messageID,
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'owner' },
      state: 'forgotten',
    },
  ]);

  const stored = ctx.readStoredText();

  expect({
    holdsKind: stored.includes('threads.delivered'),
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
  const posted = await ctx.owner.act('conversation.post', { text: 'The plum order is late.' });

  await ctx.owner.act('conversation.forget', { messageID: pickDoneValue(posted).messageID });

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
  const posted = await ctx.owner.act('conversation.post', { text: 'Morning' });

  const messageID = pickDoneValue(posted).messageID;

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
  const posted = await ctx.owner.act('conversation.post', { text: 'Morning' });

  const messageID = pickDoneValue(posted).messageID;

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
  const posted = await ctx.owner.act('conversation.post', { text: 'Morning' });

  const messageID = pickDoneValue(posted).messageID;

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

test('it returns only the outcome when you forget a delivered message', async () => {
  const ctx = await setupTest();
  const sent = await ctx.sendReading('n-1', 'Soil is dry in bed 3');
  const forgotten = await ctx.owner.act('conversation.forget', { messageID: sent.messageID });

  expect(pickDoneValue(forgotten)).toStrictEqual({
    kind: 'forgotten',
  });
});

test('it reads only the forgotten messages, in order, across a restart', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Keep' });

  const dropOne = await ctx.owner.act('conversation.post', { text: 'Drop one' });

  await ctx.owner.act('conversation.post', { text: 'Keep too' });

  const dropTwo = await ctx.owner.act('conversation.post', { text: 'Drop two' });

  const dropOneID = pickDoneValue(dropOne).messageID;
  const dropTwoID = pickDoneValue(dropTwo).messageID;

  await ctx.owner.act('conversation.forget', { messageID: dropTwoID });
  await ctx.owner.act('conversation.forget', { messageID: dropOneID });

  const owner = await ctx.restart();
  const forgotten = await owner.act('conversation.read', { forgotten: true });

  const later = await owner.act('conversation.read', {
    forgotten: true,
    afterMessageID: dropOneID,
  });

  expect({
    forgotten: pickDoneValue(forgotten).map((message) => [message.messageID, message.state]),
    later: pickDoneValue(later).map((message) => [message.messageID, message.state]),
  }).toStrictEqual({
    forgotten: [
      [dropOneID, 'forgotten'],
      [dropTwoID, 'forgotten'],
    ],
    later: [[dropTwoID, 'forgotten']],
  });
});
