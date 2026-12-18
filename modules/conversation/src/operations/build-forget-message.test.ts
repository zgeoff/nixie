import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { readLogEvents } from '../test-utils/read-log-events.ts';
import { startConversationHost } from '../test-utils/start-conversation-host.ts';

function setupTest() {
  return startConversationHost();
}

test('#describe shows the words a forget would remove, on a choice labelled Forget', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner().act('conversation.post', { text: 'My door code is 4417' });
  const description = await ctx.describe('conversation.forget', pickDoneValue(posted).messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'My door code is 4417' }],
    approveLabel: 'Forget',
  });
});

test('#describe offers only a choice that changes nothing for a message no one posted', async () => {
  const ctx = await setupTest();
  const description = await ctx.describe('conversation.forget', 'no-such-message');

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
    approveLabel: 'Forget',
    approvingChangesNothing: true,
  });
});

test('#describe offers only a choice that changes nothing for a message already forgotten', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner().act('conversation.post', { text: 'My door code is 4417' });

  const messageID = pickDoneValue(posted).messageID;

  await ctx.owner().act('conversation.forget', { messageID });

  const description = await ctx.describe('conversation.forget', messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
    approveLabel: 'Forget',
    approvingChangesNothing: true,
  });
});

test('#describe says the words could not be opened for a damaged message, and leaves the forget to approve', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner().act('conversation.post', { text: 'My door code is 4417' });
  const events = await readLogEvents(ctx.store);

  const event = events.find((logged) => logged.kind === 'threads.delivered');

  await seedDamagedPayload(ctx.store, event?.eventID ?? 'missing');

  const description = await ctx.describe('conversation.forget', pickDoneValue(posted).messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'could not be opened' }],
    approveLabel: 'Forget',
  });
});

test('it reports an unknown message as not found when asked to forget it', async () => {
  const ctx = await setupTest();
  const forgotten = await ctx.owner().act('conversation.forget', { messageID: 'no-such-message' });

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { kind: 'not-found' },
  });
});

test('it keeps a forgotten message in place with no text, and erases its event', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner().act('conversation.post', { text: 'My door code is 4417' });

  const messageID = pickDoneValue(posted).messageID;

  const forgotten = await ctx.owner().act('conversation.forget', { messageID });
  const read = await ctx.owner().act('conversation.read', {});
  const events = await readLogEvents(ctx.store);

  const postedEvent = events.find((event) => event.kind === 'threads.delivered');

  expect({
    forgotten: pickDoneValue(forgotten),
    messages: pickDoneValue(read),
    payload: postedEvent?.payload,
  }).toStrictEqual({
    forgotten: { kind: 'forgotten', sources: [] },
    messages: [
      {
        messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'forgotten',
      },
    ],
    payload: { kind: 'erased', erasedAtMs: 1_800_000_000_000 },
  });
});

test('it leaves no trace of forgotten text in the database', async () => {
  const ctx = await setupTest();

  const posted = await ctx
    .owner()
    .act('conversation.post', { text: 'sentinel-copper-teapot-5821' });

  await ctx.owner().act('conversation.forget', { messageID: pickDoneValue(posted).messageID });

  const stored = Buffer.from(ctx.store.readBytes()).toString('latin1');

  expect({
    holdsKind: stored.includes('threads.delivered'),
    holdsText: stored.includes('sentinel-copper-teapot-5821'),
  }).toStrictEqual({ holdsKind: true, holdsText: false });
});

test('it reports a message forgotten twice as already forgotten', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner().act('conversation.post', { text: 'Morning' });

  const messageID = pickDoneValue(posted).messageID;

  await ctx.owner().act('conversation.forget', { messageID });

  const again = await ctx.owner().act('conversation.forget', { messageID });

  expect(pickDoneValue(again)).toStrictEqual({ kind: 'already-forgotten' });
});

test.each(['plain', 'rebuild'] as const)(
  'it erases only the copy when a delivered message is forgotten, and names the source it copied, after a %s restart',
  async (how) => {
    const ctx = await setupTest();

    await ctx.owner().act('conversation.post', { text: 'How is bed 3?' });
    await ctx.owner().act('garden.send', { noteID: 'n-1' });
    await ctx.restart(how);

    const read = await ctx.owner().act('conversation.read', {});

    const messageID = pickDoneValue(read).at(-1)?.messageID ?? 'missing';

    const forgotten = await ctx.owner().act('conversation.forget', { messageID });

    expect(pickDoneValue(forgotten)).toStrictEqual({
      kind: 'forgotten',
      sources: [{ sender: 'garden', type: 'garden.note', id: 'n-1' }],
    });
  },
);

test('it reads only the forgotten messages, in order, across a restart', async () => {
  const ctx = await setupTest();

  await ctx.owner().act('conversation.post', { text: 'Keep' });

  const dropOne = await ctx.owner().act('conversation.post', { text: 'Drop one' });

  await ctx.owner().act('conversation.post', { text: 'Keep too' });

  const dropTwo = await ctx.owner().act('conversation.post', { text: 'Drop two' });

  const dropOneID = pickDoneValue(dropOne).messageID;
  const dropTwoID = pickDoneValue(dropTwo).messageID;

  await ctx.owner().act('conversation.forget', { messageID: dropTwoID });
  await ctx.owner().act('conversation.forget', { messageID: dropOneID });
  await ctx.restart();

  const owner = ctx.owner();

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
