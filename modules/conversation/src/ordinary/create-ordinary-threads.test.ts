import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import invariant from 'tiny-invariant';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { createTestConversation } from '../test-utils/create-test-conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import { schemas } from './schemas.ts';
import type { OrdinaryDelivered, OrdinaryDelivery } from './types.ts';

async function setupTest() {
  const assistant = { id: 'assistant', label: 'Assistant' };
  const deliveries: OrdinaryDelivery[] = [];
  const delivery: { result?: OrdinaryDelivered } = {};

  const built = createTestConversation({
    ownerID: 'owner',
    assistantID: assistant.id,
    ordinary: {
      userID: 'owner',
      originalAgentID: 'first-agent',
      readAgentID: (_wired, actorID) => {
        const agentID = actorID === assistant.id ? 'first-agent' : null;

        return Promise.resolve(agentID);
      },
      readAgentName: () => Promise.resolve(null),
      resolveAgent: (_wired, choice) => {
        const agent =
          choice.model === 'not-available' ? null : { agentID: choice.agentID ?? 'second-agent' };

        return Promise.resolve(agent);
      },
      scrubText: (text) => text.replaceAll('sample-credential', '[redacted]'),
      giveWithoutRecipients: () => Promise.resolve(null),
      deliver: (_wired, post) => {
        deliveries.push(post);

        return Promise.resolve(
          delivery.result ?? {
            kind: 'accepted',
            wokenInboxIDs: post.recipients.map((recipient) => recipient.inboxID),
            wakeLimitReached: false,
          },
        );
      },
    },
  });

  const searching = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: { id: 'test', open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })) },
    report: () => {},
  });

  const host = await startTestHost({
    features: built.features,
    services: [...built.services, searching],
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
  });

  const [feature] = built.features;
  const ordinary = built.ordinary;

  invariant(ordinary !== undefined);

  await host.write(feature, (tx) => built.open(tx.wired));

  const owner = host.capability();

  return {
    host,
    feature,
    owner,
    ordinary,
    deliveries,
    delivery,
    asAssistant: (inboxID: string) =>
      host.host.capability(
        assistant,
        ['conversation.post-thread', 'conversation.change-own-model'],
        { cause: [{ type: 'threads.thread', id: inboxID }] },
      ),
    open: async (message: string) => {
      const result = await owner.act('conversation.create-thread', { message });

      return schemas.receiptSchema.parse(pickDoneValue(result));
    },
  };
}

test('it registers the signed tools and preserves the client opening provenance', async () => {
  const ctx = await setupTest();
  const listings = await ctx.host.read(ctx.feature, (tx) => ctx.owner.listOffered(tx.wired));

  expect(
    listings.filter((one) => one.toolName.startsWith('threads_')).map((one) => one.toolName),
  ).toContain('threads_create');

  const opened = await ctx.owner.act('conversation.create-thread', {
    message: 'Guide: bare roots',
    pasted: [{ start: 7, end: 17, source: 'pasted' }],
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_700_000_000_000,
  });

  const opening = schemas.receiptSchema.parse(pickDoneValue(opened));

  const read = await ctx.owner.act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(opening.threadID),
  });

  const page = pickDoneValue(read);

  expect(page.thread.participants[0]?.inboxID).not.toBe(opening.threadID);

  expect(page.messages).toMatchObject([
    {
      author: { kind: 'user' },
      messageID: opening.messageID,
      pasted: [{ start: 7, end: 17, source: 'pasted' }],
      zone: 'Europe/Lisbon',
      writtenAtMs: 1_700_000_000_000,
    },
  ]);
});

test('it reads a native conversation post after forgetting its text and attachments', async () => {
  const ctx = await setupTest();

  const query = { threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID) };

  const posted = await ctx.owner.act('conversation.post', {
    text: 'A map of the orchard',
    files: ['orchard-map'],
  });

  const messageID = pickDoneValue(posted).messageID;

  const before = await ctx.owner.act('conversation.read-thread', query);

  expect(pickDoneValue(before).messages).toMatchObject([
    { messageID, text: 'A map of the orchard', fileIDs: ['orchard-map'] },
  ]);

  const forgotten = await ctx.owner.act('conversation.forget', { messageID });

  expect(pickDoneValue(forgotten)).toStrictEqual({ kind: 'forgotten' });

  const client = await ctx.owner.act('conversation.read-thread', query);

  const history = await ctx.owner.act('conversation.history', {
    ...query,
    messageID: field.id('threads.message').parse(messageID),
  });

  const messages = pickDoneValue(client).messages;
  const items = pickDoneValue(history).items;
  const marker = { messageID, author: { kind: 'user' }, text: null };

  expect([messages, items]).toMatchObject([[marker], [marker]]);
  expect(messages[0]).not.toHaveProperty('fileIDs');
  expect(items[0]).not.toHaveProperty('fileIDs');
});

test('it names peer posts delivered to the request inbox after the request began', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open('Pot up the rosemary.');

  const threadID = schemas.threadIDInput.parse(opened.threadID);

  const read = await ctx.owner.act('conversation.read-thread', { threadID });

  const [member] = pickDoneValue(read).thread.participants;

  invariant(member !== undefined);

  const assistant = ctx.asAssistant(CONVERSATION_THREAD_ID);

  const before = await assistant.act('conversation.post-thread', {
    threadID,
    message: 'The pot is ready.',
  });

  pickDoneValue(before);

  const startedSeq = await ctx.host.read(ctx.feature, (tx) => tx.readHeadSeq());

  const after = await assistant.act('conversation.post-thread', {
    threadID,
    message: 'The pot has a drain hole.',
  });

  const later = pickDoneValue(after);

  const user = await ctx.owner.act('conversation.send', {
    threadID,
    membershipVersion: pickDoneValue(read).thread.membershipVersion,
    message: 'Add the grit.',
  });

  pickDoneValue(user);

  const posts = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readLaterPeerMessages(tx.wired, member, startedSeq),
  );

  expect(posts).toStrictEqual([later.messageID]);
});

test('it rejects stale membership and returns the same receipt on a keyed repeat', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Potting notes');

  const input = {
    threadID: schemas.threadIDInput.parse(opening.threadID),
    message: 'Cover the roots',
    membershipVersion: 2,
  };

  const stale = await ctx.owner.act('conversation.send', input);

  expect(stale).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'membership-changed', membershipVersion: 1 },
  });

  const send = { ...input, membershipVersion: 1 };

  const first = await ctx.owner.act('conversation.send', send, { once: 'one-send' });
  const repeat = await ctx.owner.act('conversation.send', send, { once: 'one-send' });

  expect(pickDoneValue(repeat)).toStrictEqual(pickDoneValue(first));

  expect(ctx.deliveries.map((one) => one.message.words.text)).toStrictEqual([
    'Potting notes',
    'Cover the roots',
  ]);
});

test('it stores a capped cross-thread post and only the intended inbox can hydrate it', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Garden notes');

  ctx.delivery.result = { kind: 'accepted', wokenInboxIDs: [], wakeLimitReached: true };

  const sent = await ctx.asAssistant(CONVERSATION_THREAD_ID).actByName('conversation.post-thread', {
    threadID: opening.threadID,
    message: 'Use the shallow tray',
    replyTo: opening.messageID,
  });

  const post = schemas.receiptSchema.parse(pickDoneValue(sent));

  expect(post).toMatchObject({ wakes: false, wakeLimitReached: true });

  const recipient = ctx.deliveries.at(-1)?.recipients[0];

  invariant(recipient !== undefined);

  const messages = await ctx.host.read(ctx.feature, async (tx) => ({
    target: await ctx.ordinary.readMessage(tx.wired, {
      messageID: post.messageID,
      inboxID: recipient.inboxID,
    }),
    unrelated: await ctx.ordinary.readMessage(tx.wired, {
      messageID: post.messageID,
      inboxID: CONVERSATION_THREAD_ID,
    }),
  }));

  expect(messages).toMatchObject({
    target: {
      author: { kind: 'agent', agentID: 'first-agent' },
      originThreadID: CONVERSATION_THREAD_ID,
      replyTo: opening.messageID,
      words: { text: 'Use the shallow tray' },
    },
    unrelated: null,
  });

  const query = { threadID: schemas.threadIDInput.parse(opening.threadID) };

  const client = await ctx.owner.act('conversation.read-thread', query);
  const history = await ctx.owner.act('conversation.history', query);

  expect(pickDoneValue(client).messages.map((one) => one.author.kind)).toStrictEqual([
    'user',
    'agent',
    'feature',
  ]);

  expect(pickDoneValue(history).items.map((one) => one.author.kind)).toStrictEqual([
    'user',
    'agent',
  ]);
});

test('it checks files without recipients and rolls back a refused post', async () => {
  const ctx = await setupTest();

  ctx.delivery.result = { kind: 'no-file', fileID: 'missing-file' };

  const post = await ctx.asAssistant(CONVERSATION_THREAD_ID).actByName('conversation.post-thread', {
    threadID: CONVERSATION_THREAD_ID,
    message: 'See the sketch',
    files: ['missing-file'],
  });

  expect(post).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-file', fileID: 'missing-file' },
  });

  expect(ctx.deliveries.at(-1)).toMatchObject({
    recipients: [],
    message: { words: { fileIDs: ['missing-file'] } },
  });

  const posted = await ctx.host.readKindPayloads(ORDINARY_KINDS.posted);

  expect(posted).toStrictEqual([]);
});

test('it returns the same opening for a repeated schedule occurrence', async () => {
  const ctx = await setupTest();

  const opened = await ctx.host.write(ctx.feature, async (tx) => {
    const opening = {
      key: 'schedule-1/1800000000000',
      scheduleID: 'schedule-1',
      dueAtMs: 1_800_000_000_000,
      agentID: 'second-agent',
      author: { kind: 'agent', agentID: 'first-agent' } as const,
      originThreadID: CONVERSATION_THREAD_ID,
      message: 'Check the seed trays',
    };

    const first = await ctx.ordinary.writeScheduledOpening(tx.wired, opening);
    const repeat = await ctx.ordinary.writeScheduledOpening(tx.wired, opening);

    return { first, repeat };
  });

  expect(opened.first).toStrictEqual(opened.repeat);

  expect(ctx.deliveries).toMatchObject([
    {
      resetsWakeCount: true,
      message: { scheduleID: 'schedule-1', author: { kind: 'agent', agentID: 'first-agent' } },
    },
  ]);
});

test('it delivers a due note to the thread participants once and retains its original due time', async () => {
  const ctx = await setupTest();

  const note = {
    key: 'note-1/1800000000000',
    threadID: CONVERSATION_THREAD_ID,
    reminderID: 'note-1',
    dueAtMs: 1_800_000_000_000,
    text: 'Check the greenhouse vents',
  };

  const first = await ctx.host.write(ctx.feature, (tx) =>
    ctx.ordinary.writeDueNote(tx.wired, note),
  );

  const repeat = await ctx.host.write(ctx.feature, (tx) =>
    ctx.ordinary.writeDueNote(tx.wired, note),
  );

  expect(repeat).toStrictEqual(first);

  expect(ctx.deliveries).toMatchObject([
    {
      dueAtMs: 1_800_000_000_000,
      resetsWakeCount: true,
      message: { author: { kind: 'reminder', reminderID: 'note-1' } },
      recipients: [{ inboxID: CONVERSATION_THREAD_ID }],
    },
  ]);
});

test('it redacts live words and drops erased words from an exact lookup', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('sample-credential in a sealed envelope');

  const query = {
    threadID: schemas.threadIDInput.parse(opening.threadID),
    messageID: field.id('conversation.message').parse(opening.messageID),
  };

  const beforeReading = await ctx.owner.act('conversation.history', query);

  const before = pickDoneValue(beforeReading);

  expect(before.items[0]?.text).toBe('[redacted] in a sealed envelope');

  await ctx.host.write(ctx.feature, (tx) => ctx.ordinary.forgetMessage(tx.wired, opening));

  const afterReading = await ctx.owner.act('conversation.history', query);

  const after = pickDoneValue(afterReading);

  expect(after.items[0]?.text).toBeNull();

  const scoped = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.recordLookup.readPlaces(tx.wired, {
      threadID: opening.threadID,
      participantID: 'first-agent',
      includesFailures: true,
    }),
  );

  expect(scoped).toStrictEqual({ threads: [], places: [] });
});

test('it changes the acting agent model for its own continuing inbox', async () => {
  const ctx = await setupTest();

  const changed = await ctx
    .asAssistant(CONVERSATION_THREAD_ID)
    .actByName('conversation.change-own-model', { model: 'compact' });

  expect(changed).toMatchObject({
    kind: 'done',
    value: { threadID: CONVERSATION_THREAD_ID, agentID: 'first-agent', model: 'compact' },
  });

  const member = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readParticipation(tx.wired, CONVERSATION_THREAD_ID),
  );

  expect(member?.model).toBe('compact');
});

test('it clears the override on the same membership when you restore the agent’s default', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Seed inventory');

  const threadID = schemas.threadIDInput.parse(opening.threadID);
  const target = { threadID, agentID: 'second-agent' };

  const named = await ctx.owner.act('conversation.change-model', { ...target, model: 'compact' });

  const before = pickDoneValue(named);

  const cleared = await ctx.owner.act('conversation.change-model', { ...target, model: null });
  const after = await ctx.owner.act('conversation.read-thread', { threadID });

  const inherited = { ...before, model: null };

  expect(pickDoneValue(cleared)).toStrictEqual(inherited);
  expect(pickDoneValue(after).thread.participants).toStrictEqual([inherited]);
});
