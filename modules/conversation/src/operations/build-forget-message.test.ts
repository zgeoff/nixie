import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { buildGarden } from '../test-utils/build-garden.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { pickReceipt } from '../test-utils/pick-receipt.ts';
import { readLogEvents } from '../test-utils/read-log-events.ts';

async function setupTest() {
  const inbox = conversation();

  const testHost = await startTestHost({
    features: [inbox.feature, buildGarden(inbox.deliverFrom('garden-bot'))],
    startMs: 1_800_000_000_000,
  });

  return {
    store: testHost.store,
    owner: testHost.capability(),
    readEvents: () => readLogEvents(testHost.store),
    readKindPayloads: testHost.readKindPayloads,
    restart: async (projectionVersion: string | null) => {
      const next = conversation();

      const projections = next.feature.projections.map((projection) => ({
        ...projection,
        version: projectionVersion ?? projection.version,
      }));

      const restarted = await testHost.restart([
        { ...next.feature, projections },
        buildGarden(next.deliverFrom('garden-bot')),
      ]);

      return restarted.capability();
    },
    describeForget: (messageID: string) =>
      testHost.read(inbox.feature, (tx) =>
        Promise.resolve(
          inbox.feature.operations['conversation.forget'].describe({ messageID }, tx),
        ),
      ),
  };
}

test('#describe shows the words a forget would remove, on a choice labelled Forget', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });
  const description = await ctx.describeForget(pickDoneValue(posted).messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'My door code is 4417' }],
    approveLabel: 'Forget',
  });
});

test('#describe offers only a choice that changes nothing for a message no one posted', async () => {
  const ctx = await setupTest();
  const description = await ctx.describeForget('no-such-message');

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
    approveLabel: 'Forget',
    approvingChangesNothing: true,
  });
});

test('#describe offers only a choice that changes nothing for a message already forgotten', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });

  const messageID = pickDoneValue(posted).messageID;

  await ctx.owner.act('conversation.forget', { messageID });

  const description = await ctx.describeForget(messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
    approveLabel: 'Forget',
    approvingChangesNothing: true,
  });
});

test('#describe says the words could not be opened for a damaged message, and leaves the forget to approve', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });
  const events = await ctx.readEvents();

  const event = events.find((logged) => logged.kind === 'conversation.posted');

  await seedDamagedPayload(ctx.store, event?.eventID ?? 'missing');

  const description = await ctx.describeForget(pickDoneValue(posted).messageID);

  expect(description).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'could not be opened' }],
    approveLabel: 'Forget',
  });
});

test('it reports an unknown message as not found when asked to forget it', async () => {
  const ctx = await setupTest();
  const forgotten = await ctx.owner.act('conversation.forget', { messageID: 'no-such-message' });

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { kind: 'not-found' },
  });
});

test('it keeps a forgotten message in place with no text, and erases its event', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'My door code is 4417' });

  const messageID = pickDoneValue(posted).messageID;

  const forgotten = await ctx.owner.act('conversation.forget', { messageID });
  const read = await ctx.owner.act('conversation.read', {});
  const events = await ctx.readEvents();

  const postedEvent = events.find((event) => event.kind === 'conversation.posted');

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
  const posted = await ctx.owner.act('conversation.post', { text: 'sentinel-copper-teapot-5821' });

  await ctx.owner.act('conversation.forget', { messageID: pickDoneValue(posted).messageID });

  const stored = Buffer.from(ctx.store.readBytes()).toString('latin1');

  expect({
    holdsKind: stored.includes('conversation.posted'),
    holdsText: stored.includes('sentinel-copper-teapot-5821'),
  }).toStrictEqual({ holdsKind: true, holdsText: false });
});

test('it erases the zone and the written time of a forgotten message with its words', async () => {
  const ctx = await setupTest();

  const posted = await ctx.owner.act('conversation.post', {
    text: 'My door code is 4417',
    zone: 'Sentinel/Copper_Teapot',
    writtenAtMs: 1_799_999_123_457,
  });

  await ctx.owner.act('conversation.forget', { messageID: pickDoneValue(posted).messageID });

  const messages = await ctx.readKindPayloads('conversation.posted');
  const [postAction] = await ctx.readKindPayloads('kernel.action-started');

  const stored = Buffer.from(ctx.store.readBytes()).toString('latin1');

  expect({
    messages,
    postAction,
    holdsZone: stored.includes('Sentinel/Copper_Teapot'),
    holdsWrittenTime: stored.includes('1799999123457'),
  }).toStrictEqual({
    messages: [{ kind: 'erased', erasedAtMs: 1_800_000_000_000 }],
    postAction: { kind: 'erased', erasedAtMs: 1_800_000_000_000 },
    holdsZone: false,
    holdsWrittenTime: false,
  });
});

test('it reports a message forgotten twice as already forgotten', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'Morning' });

  const messageID = pickDoneValue(posted).messageID;

  await ctx.owner.act('conversation.forget', { messageID });

  const again = await ctx.owner.act('conversation.forget', { messageID });

  expect(pickDoneValue(again)).toStrictEqual({ kind: 'already-forgotten' });
});

test('it erases only the copy when a delivered message is forgotten, and names the source it copied', async () => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  const receipt = pickReceipt(pickDoneValue(sent));

  const forgotten = await ctx.owner.act('conversation.forget', {
    messageID: receipt,
  });

  const events = await ctx.readEvents();

  const featureEvents = events.filter((event) => !event.kind.startsWith('kernel.'));

  expect({
    forgotten: pickDoneValue(forgotten),
    events: featureEvents.map((event) => [event.kind, event.subject.type, event.payload.kind]),
  }).toStrictEqual({
    forgotten: {
      kind: 'forgotten',
      sources: [{ sender: 'garden-bot', type: 'garden.note', id: 'n-1' }],
    },
    events: [
      ['garden.noted', 'garden.note', 'present'],
      ['conversation.received', 'conversation.message', 'erased'],
      ['events.erased', 'conversation.message', 'present'],
      ['events.erased', 'kernel.action', 'present'],
    ],
  });
});

test('it still names the source of a forgotten copy after a projection rebuild', async () => {
  const ctx = await setupTest();

  const sent = await ctx.owner.act('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: 'n-1',
    failAfter: false,
  });

  const receipt = pickReceipt(pickDoneValue(sent));

  const owner = await ctx.restart('rebuild-check');

  const forgotten = await owner.act('conversation.forget', {
    messageID: receipt,
  });

  expect(pickDoneValue(forgotten)).toStrictEqual({
    kind: 'forgotten',
    sources: [{ sender: 'garden-bot', type: 'garden.note', id: 'n-1' }],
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

  const owner = await ctx.restart(null);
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
