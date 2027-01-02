import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { createKernelPorts, field } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import type { FileRefusal } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { createTestConversation } from '../test-utils/create-test-conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import { schemas } from './schemas.ts';
import type { Participant } from './types.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const assistant = { id: 'assistant', label: 'Assistant' };
  const guest = { id: 'guest', label: 'Guest agent' };

  const actors = new Map([
    [assistant.id, 'first-agent'],
    [guest.id, 'second-agent'],
  ]);

  const files: { refusal: FileRefusal | null; missingWithoutRecipients: string | null } = {
    refusal: null,
    missingWithoutRecipients: null,
  };

  const stopped: Participant[] = [];
  const policy: { askOn: string | null } = { askOn: null };

  const retired = new Set<string>();

  const createParts = () => {
    const conversation = createTestConversation({
      capability: kernelPorts.capability,
      ownerID: 'owner',
      assistantID: assistant.id,
      ordinary: {
        isUser: (id) => id === 'owner',
        initialAgentID: 'first-agent',
        readAgentID: (_wired, actorID) => Promise.resolve(actors.get(actorID) ?? null),
        readAgentName: (_wired, agentID) => {
          const name = retired.has(agentID) ? null : `The ${agentID}`;

          return Promise.resolve(name);
        },
        resolveAgent: (_wired, choice) => {
          const agent =
            choice.model === 'not-available' ? null : { agentID: choice.agentID ?? 'second-agent' };

          return Promise.resolve(agent);
        },
        scrubText: (text) => text.replaceAll('sample-credential', '[redacted]'),
        giveWithoutRecipients: (_wired, delivery) => {
          const fileID = delivery.message.words.fileIDs?.find(
            (id) => id === files.missingWithoutRecipients,
          );

          const refusal = fileID === undefined ? null : ({ kind: 'no-file', fileID } as const);

          return Promise.resolve(refusal);
        },
        stopMembershipTriggers: (_wired, participant) => {
          stopped.push(participant);

          return Promise.resolve([]);
        },
        readMembershipTriggers: () => Promise.resolve([]),
      },
      giveFiles: () => Promise.resolve(files.refusal),
      wakeLimit: { times: 1 },
    });

    const searching = search.create({
      openKeywordIndex: buildFakeKeywordIndex,
      encoder: {
        id: 'test',
        open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })),
      },
      report: () => {},
    });

    return { conversation, services: [...conversation.services, searching] };
  };

  const parts = createParts();
  const built = parts.conversation;

  const host = await startTestHost({
    ports: kernelPorts,
    features: built.features,
    services: parts.services,
    actors: [{ id: 'owner', label: 'Owner' }, assistant, guest],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: policy.askOn === input.operation && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'Test policy', credits: [] },
      }),
  });

  const deliveredClear = z.object({
    threadID: z.string(),
    wakes: z.boolean(),
    wakeChain: z.string().exactOptional(),
  });

  const deliveredPayload = z.object({
    reference: z.object({ id: z.string() }),
    dueAtMs: z.number().exactOptional(),
  });

  const [feature] = built.features;
  const ordinary = built.ordinary;

  invariant(ordinary !== undefined);

  await host.write(feature, (tx) => built.open(tx.wired));

  const owner = host.capability();

  const asAssistant = (inboxID: string) =>
    host.host.capability(
      assistant,
      [
        'conversation.post-thread',
        'conversation.forget',
        'conversation.change-own-model',
        'conversation.add-agent-to-thread',
        'conversation.remove-agent-from-thread',
      ],
      { cause: [{ type: 'threads.thread', id: inboxID }] },
    );

  const asGuest = (participant: Participant) =>
    host.host.capability(guest, ['conversation.post-thread'], {
      cause: [
        { type: 'conversation.membership', id: participant.membershipID },
        { type: 'threads.thread', id: participant.inboxID },
      ],
    });

  return {
    host,
    feature,
    owner,
    ordinary,

    // The kind of each event that a feature or a service wrote, without the kernel's own of the action.
    readWritten: async () => {
      const events = await host.readOpenedLog();

      return events
        .map((event) => event.envelope.kind)
        .filter((kind) => !kind.startsWith('kernel.'));
    },

    // The host and ports that a restart gives after rebuilding every projection from the log.
    restartRebuilt: async () => {
      const next = createParts();

      await seedStaleProjections(host.store);

      const restarted = await host.restart(next.conversation.features, next.services);

      const [rebuiltFeature] = next.conversation.features;
      const rebuiltOrdinary = next.conversation.ordinary;

      invariant(rebuiltOrdinary !== undefined);

      return { host: restarted, feature: rebuiltFeature, ordinary: rebuiltOrdinary };
    },
    reopen: () => host.write(feature, (tx) => built.open(tx.wired)),
    files,

    readDeliveries: async () => {
      const events = await host.readOpenedLog();

      return events
        .filter((event) => event.envelope.kind === 'threads.delivered')
        .map((event) => {
          const clear = deliveredClear.parse(event.envelope.clear);
          const payload = deliveredPayload.parse(JSON.parse(event.texts[0] ?? '{}'));

          return {
            inboxID: clear.threadID,
            messageID: payload.reference.id,
            wakes: clear.wakes,
            wakeChain: clear.wakeChain,
            dueAtMs: payload.dueAtMs,
          };
        });
    },
    stopped,
    policy,
    retired,
    asAssistant,

    asGuest,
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

test('it shows the opening words on the card that asks to forget them', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Hang the herbs beside the window.');

  ctx.policy.askOn = 'conversation.forget';

  const asked = await ctx
    .asAssistant(CONVERSATION_THREAD_ID)
    .act('conversation.forget', { messageID: opening.messageID });

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect(asked.kind).toBe('asked');

  expect(pickDoneValue(questions)).toMatchObject([
    {
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Forget this message',
          fields: [{ label: 'Message', value: 'Hang the herbs beside the window.' }],
        },
      },
    },
  ]);
});

test('it names a thread across reads and a rebuild without changing the opening, order or deliveries', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Mark the row.\nStart at the north gate.');
  const later = await ctx.open('Weigh the crop.');

  const threadID = schemas.threadIDInput.parse(opening.threadID);

  const deliveries = await ctx.readDeliveries();

  const named = await ctx.owner.act('conversation.rename-thread', {
    threadID,
    title: '  Trial plot  ',
  });

  expect(pickDoneValue(named)).toBeNull();

  const page = await ctx.owner.act('conversation.list', {});
  const read = await ctx.owner.act('conversation.read-thread', { threadID });
  const lookup = await ctx.owner.act('conversation.find', { query: 'TRIAL' });
  const old = await ctx.owner.act('conversation.find', { query: 'Mark the row' });

  const expected = { threadID, hasCustomTitle: true, subject: 'Trial plot' };

  const log = await ctx.host.readOpenedLog();

  const renamed = log.find((event) => event.envelope.kind === 'conversation.thread-renamed');

  const after = await ctx.readDeliveries();

  expect(pickDoneValue(page).items.slice(0, 2)).toMatchObject([
    { threadID: later.threadID },
    expected,
  ]);

  expect(pickDoneValue(read).thread).toMatchObject(expected);

  expect(pickDoneValue(read).messages).toMatchObject([
    { messageID: opening.messageID, text: 'Mark the row.\nStart at the north gate.' },
  ]);

  expect(pickDoneValue(lookup).items).toMatchObject([expected]);
  expect(pickDoneValue(old).items).toStrictEqual([]);
  expect(renamed?.envelope.subject.id).toBe(threadID);
  expect(JSON.stringify(log.map((event) => event.envelope.clear))).not.toContain('Trial plot');
  expect(after).toStrictEqual(deliveries);

  const restarted = await ctx.restartRebuilt();
  const rebuilt = await restarted.host.capability().act('conversation.read-thread', { threadID });

  expect(pickDoneValue(rebuilt)).toStrictEqual(pickDoneValue(read));
});

test('it keeps a thread title through a heartbeat change and the heartbeat through a title reset', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Count the pots.');

  const threadID = schemas.threadIDInput.parse(opening.threadID);

  await ctx.owner.act('conversation.rename-thread', { threadID, title: 'Greenhouse' });
  await ctx.owner.act('conversation.set-heartbeat', { threadID, minutes: 30 });

  const named = await ctx.owner.act('conversation.find', { query: 'Greenhouse' });

  await ctx.owner.act('conversation.rename-thread', { threadID, title: null });

  const reset = await ctx.owner.act('conversation.read-thread', { threadID });

  expect(pickDoneValue(named).items).toMatchObject([
    { threadID, subject: 'Greenhouse', hasCustomTitle: true, heartbeatMinutes: 30 },
  ]);

  expect(pickDoneValue(reset).thread).toMatchObject({
    subject: 'Count the pots.',
    heartbeatMinutes: 30,
  });

  expect(pickDoneValue(reset).thread).not.toHaveProperty('hasCustomTitle');
});

test('it resets to the first nonblank line and never resurrects a forgotten opening or an older title', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('\n  Gather the windfalls.\nLeave the pears.');

  const threadID = schemas.threadIDInput.parse(opening.threadID);
  const title = 'Orchard chores';

  await ctx.owner.act('conversation.rename-thread', { threadID, title });
  await ctx.owner.act('conversation.rename-thread', { threadID, title: null });

  const automatic = await ctx.owner.act('conversation.read-thread', { threadID });

  expect(pickDoneValue(automatic).thread.subject).toBe('Gather the windfalls.');
  expect(pickDoneValue(automatic).thread).not.toHaveProperty('hasCustomTitle');

  await ctx.owner.act('conversation.rename-thread', { threadID, title });
  await ctx.owner.act('conversation.rename-thread', { threadID, title: 'Tools sample-credential' });
  await ctx.owner.act('conversation.forget', { messageID: opening.messageID });

  const explicit = await ctx.owner.act('conversation.read-thread', { threadID });
  const old = await ctx.owner.act('conversation.find', { query: title });

  expect(pickDoneValue(explicit).thread.subject).toBe('Tools [redacted]');
  expect(pickDoneValue(old).items).toStrictEqual([]);

  await ctx.owner.act('conversation.rename-thread', { threadID, title: null });

  const restarted = await ctx.restartRebuilt();
  const fallback = await restarted.host.capability().act('conversation.read-thread', { threadID });

  expect(pickDoneValue(fallback).thread.subject).toBe('Thread');
  expect(pickDoneValue(fallback).thread).not.toHaveProperty('hasCustomTitle');
});

test.each([
  ['blank', '  '],
  ['multiline', 'Spring\nSummer'],
  ['oversized', 'x'.repeat(121)],
])('it rejects %s titles and keeps the existing title', async (_kind, title) => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  await ctx.owner.act('conversation.rename-thread', { threadID, title: 'Planting' });

  const result = await ctx.owner.act('conversation.rename-thread', { threadID, title });

  expect(result.kind).toBe('invalid');

  const read = await ctx.owner.act('conversation.read-thread', { threadID });

  expect(pickDoneValue(read).thread.subject).toBe('Planting');
});

test('it refuses an unknown thread or an agent changing the title even with a capability', async () => {
  const ctx = await setupTest();

  const title = 'River walk';

  const assistant = ctx.host.host.capability({ id: 'assistant', label: 'Assistant' }, [
    'conversation.rename-thread',
  ]);

  const unknown = await ctx.owner.act('conversation.rename-thread', {
    threadID: schemas.threadIDInput.parse('missing'),
    title,
  });

  const refused = await assistant.act('conversation.rename-thread', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    title,
  });

  expect([unknown, refused]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'unknown-thread' } },
    { kind: 'refused', refusal: { kind: 'unknown-thread' } },
  ]);
});

test('it keeps the place of a forgotten opening and refuses to forget it again after replay', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Prune the quince.');

  const query = { threadID: schemas.threadIDInput.parse(opening.threadID) };

  await ctx.owner.act('conversation.forget', { messageID: opening.messageID });

  const before = await ctx.owner.act('conversation.read-thread', query);
  const restarted = await ctx.restartRebuilt();

  const reader = restarted.host.capability();

  const after = await reader.act('conversation.read-thread', query);
  const again = await reader.act('conversation.forget', { messageID: opening.messageID });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'already-forgotten' } });

  expect(pickDoneValue(before).messages).toMatchObject([
    { messageID: opening.messageID, text: null },
  ]);

  expect(pickDoneValue(after)).toStrictEqual(pickDoneValue(before));
});

test('it keeps mixed thread history and erases only the selected inbox message after replay', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const post = await ctx.owner.act('conversation.post', { text: 'Use the small crate.' });

  const sent = await ctx.owner.act('conversation.send', {
    threadID,
    membershipVersion: 1,
    message: 'Leave it on the bench.',
  });

  const postedID = pickDoneValue(post).messageID;
  const sentID = pickDoneValue(sent).messageID;

  const sibling = await ctx.open('Check the spare wheels.');

  const other = { threadID: schemas.threadIDInput.parse(sibling.threadID) };

  const before = await ctx.owner.act('conversation.read-thread', { threadID });
  const otherBefore = await ctx.owner.act('conversation.read-thread', other);
  const listed = await ctx.owner.act('conversation.list', {});
  const matching = await ctx.owner.act('conversation.find', { query: 'spare wheels' });
  const forgotten = await ctx.owner.act('conversation.forget', { messageID: postedID });
  const restarted = await ctx.restartRebuilt();

  const owner = restarted.host.capability();

  const rebuilt = await owner.act('conversation.read-thread', { threadID });
  const otherRebuilt = await owner.act('conversation.read-thread', other);
  const listedRebuilt = await owner.act('conversation.list', {});
  const matchingRebuilt = await owner.act('conversation.find', { query: 'spare wheels' });

  expect(
    pickDoneValue(before).messages.map((message) => [message.messageID, message.text]),
  ).toStrictEqual([
    [postedID, 'Use the small crate.'],
    [sentID, 'Leave it on the bench.'],
  ]);

  expect({
    forgotten: pickDoneValue(forgotten),
    history: pickDoneValue(rebuilt).messages.map((message) => [message.messageID, message.text]),
    sibling: pickDoneValue(otherRebuilt),
    listed: pickDoneValue(listedRebuilt),
    matching: pickDoneValue(matchingRebuilt),
  }).toStrictEqual({
    forgotten: { kind: 'forgotten' },
    history: [
      [postedID, null],
      [sentID, 'Leave it on the bench.'],
    ],
    sibling: pickDoneValue(otherBefore),
    listed: pickDoneValue(listed),
    matching: pickDoneValue(matching),
  });

  expect(pickDoneValue(matching).items.map((thread) => thread.threadID)).toStrictEqual([
    other.threadID,
  ]);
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

test('it keeps access to a shared earlier post after replay without changing its original audience', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const postedResult = await ctx.owner.act('conversation.send', {
    threadID,
    message: 'Draw the wall shelves',
    membershipVersion: 1,
  });

  const posted = pickDoneValue(postedResult);

  const original = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readMessage(tx.wired, { inboxID: threadID, messageID: posted.messageID }),
  );

  invariant(original !== null);

  const join = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
    share: [field.id('conversation.message').parse(posted.messageID)],
  });

  expect(pickDoneValue(join)).toStrictEqual({
    threadID,
    agentID: 'second-agent',
    membershipID: expect.any(String),
    membershipVersion: 2,
  });

  const guest = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.resolveParticipant(tx.wired, { threadID, agentID: 'second-agent' }),
  );

  invariant(guest !== null);

  const shared = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readMessage(tx.wired, { inboxID: guest.inboxID, messageID: posted.messageID }),
  );

  const deliveries = await ctx.readDeliveries();
  const restarted = await ctx.restartRebuilt();

  const rebuiltShare = await restarted.host.read(restarted.feature, (tx) =>
    restarted.ordinary.readMessage(tx.wired, {
      inboxID: guest.inboxID,
      messageID: posted.messageID,
    }),
  );

  expect(deliveries.at(-1)).toMatchObject({
    inboxID: guest.inboxID,
    messageID: posted.messageID,
    wakes: false,
  });

  expect(shared?.recipientMembershipIDs).toStrictEqual(original.recipientMembershipIDs);
  expect(rebuiltShare).toStrictEqual(shared);
});

test('it finds for an inbox only what was delivered or shared to it', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const send = async (message: string, membershipVersion: number) => {
    const sent = await ctx.owner.act('conversation.send', { threadID, message, membershipVersion });

    return pickDoneValue(sent).messageID;
  };

  const shared = await send('Draw the wall shelves', 1);
  const unshared = await send('Order the brackets', 1);

  await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
    share: [field.id('conversation.message').parse(shared)],
  });

  const delivered = await send('Paint the shelves', 2);

  const guest = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.resolveParticipant(tx.wired, { threadID, agentID: 'second-agent' }),
  );

  invariant(guest !== null);

  const listHeld = async (inboxID: string) => {
    const found = await ctx.host.read(ctx.feature, (tx) =>
      ctx.ordinary.recordLookup.readPlaces(tx.wired, {
        threadID,
        inboxID,
        includesFailures: false,
      }),
    );

    return found?.places.map((place) => (place.kind === 'message' ? place.messageID : null));
  };

  expect({
    original: await listHeld(CONVERSATION_THREAD_ID),
    joinedLater: await listHeld(guest.inboxID),
    unknown: await listHeld('no-such-inbox'),
  }).toStrictEqual({
    original: [shared, unshared, delivered],
    joinedLater: [shared, delivered],
    unknown: undefined,
  });
});

test('it finds for an inbox an earlier post that only its delivery stands for, until you forget it', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const posted = await ctx.owner.act('conversation.post', { text: 'Use the small crate.' });

  const earlier = pickDoneValue(posted).messageID;

  await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
    share: [field.id('conversation.message').parse(earlier)],
  });

  const guest = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.resolveParticipant(tx.wired, { threadID, agentID: 'second-agent' }),
  );

  invariant(guest !== null);

  const readHeld = () =>
    ctx.host.read(ctx.feature, async (tx) => {
      const lookup = ctx.ordinary.recordLookup;

      const found = await lookup.readPlaces(tx.wired, {
        threadID,
        inboxID: guest.inboxID,
        includesFailures: false,
      });

      const places = found?.places ?? [];
      const ids = places.flatMap((place) => (place.kind === 'message' ? [place.messageID] : []));

      const texts = await lookup.readTexts(tx.wired, ids);

      return { places, texts: [...texts.values()] };
    });

  const shared = await readHeld();

  await ctx.owner.act('conversation.forget', { messageID: earlier });

  const forgotten = await readHeld();

  expect(shared).toStrictEqual({
    places: [
      {
        kind: 'message',
        messageID: expect.any(String),
        threadID,
        seq: expect.any(Number),
        atMs: expect.any(Number),
        who: 'user',
      },
    ],
    texts: [{ text: 'Use the small crate.' }],
  });

  expect(JSON.stringify(shared.places)).not.toContain(earlier);
  expect(forgotten).toStrictEqual({ places: shared.places, texts: [null] });
});

test('it rolls back membership and its version when a shared attachment cannot be given', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const postedResult = await ctx.owner.act('conversation.send', {
    threadID,
    message: 'See the shelf diagram',
    files: ['shelf-diagram'],
    membershipVersion: 1,
  });

  const posted = pickDoneValue(postedResult);

  ctx.files.refusal = { kind: 'no-file', fileID: 'shelf-diagram' };

  const result = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
    share: [field.id('conversation.message').parse(posted.messageID)],
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'no-file' } });

  const historyResult = await ctx.owner.act('conversation.read-thread', { threadID });

  const history = pickDoneValue(historyResult);

  expect(history.thread).toMatchObject({
    membershipVersion: 1,
    participants: [{ agentID: 'first-agent' }],
  });
});

test('it keeps an accepted send receipt after joining and refuses a new send from the old composer', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);
  const draft = { threadID, message: 'Check the south wall', membershipVersion: 1 };

  const sentResult = await ctx.owner.act('conversation.send', draft, { once: 'first-draft' });

  const sent = pickDoneValue(sentResult);

  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'second-agent' });

  const retry = await ctx.owner.act('conversation.send', draft, { once: 'first-draft' });
  const stale = await ctx.owner.act('conversation.send', { ...draft, message: 'Which anchors?' });

  expect(pickDoneValue(retry)).toStrictEqual(sent);

  expect(stale).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'membership-changed', membershipVersion: 2 },
  });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries.map((one) => one.messageID)).toStrictEqual([sent.messageID]);
});

test('it intersects a captured reply audience with current membership after a rejoin and a new join', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);
  const assistant = ctx.asAssistant(threadID);

  const first = await assistant.actByName('conversation.add-agent-to-thread', {
    agentID: 'second-agent',
  });

  const added = pickDoneValue(first);

  invariant(typeof added === 'object' && added !== null && 'membershipID' in added);

  const audience = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readAudience(tx.wired, threadID),
  );

  invariant(audience !== null);

  await assistant.actByName('conversation.remove-agent-from-thread', {
    membershipID: added.membershipID,
  });

  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'second-agent' });
  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'third-agent' });

  const reply = await ctx.host.write(ctx.feature, (tx) =>
    ctx.ordinary.writeReply(tx.wired, {
      inboxID: threadID,
      key: 'initial-reply',
      sourceMessageID: 'native-reply',
      model: 'local-test',
      text: 'Use the steel brackets.',
      audienceMembershipIDs: audience.participants.map((participant) => participant.membershipID),
    }),
  );

  const deliveries = await ctx.readDeliveries();

  expect(reply).toMatchObject({ wakes: false, wakeLimitReached: false });
  expect(deliveries).toStrictEqual([]);
});

test('it keeps surviving recipients from the captured reply audience', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const firstResult = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
  });

  const first = pickDoneValue(firstResult);

  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'third-agent' });

  const guest = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.resolveParticipant(tx.wired, { threadID, agentID: 'second-agent' }),
  );

  await ctx.host.write(ctx.feature, (tx) =>
    ctx.ordinary.writeReply(tx.wired, {
      inboxID: threadID,
      key: 'surviving-reply',
      sourceMessageID: 'native-surviving-reply',
      model: 'local-test',
      text: 'Prime only the back panel.',
      audienceMembershipIDs: [first.membershipID],
    }),
  );

  const deliveries = await ctx.readDeliveries();

  invariant(guest?.membershipID === first.membershipID);

  expect(deliveries.map((one) => one.inboxID)).toStrictEqual([guest.inboxID]);
});

test('it previews pending actions and withdraws only the departing membership requests', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const joinedResult = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
  });

  const joined = pickDoneValue(joinedResult);

  const guest = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.resolveParticipant(tx.wired, { threadID, agentID: joined.agentID }),
  );

  invariant(guest !== null);

  ctx.policy.askOn = 'conversation.post-thread';

  await ctx
    .asGuest(guest)
    .actByName('conversation.post-thread', { threadID, message: 'Sand the edges.' });

  await ctx
    .asAssistant(threadID)
    .actByName('conversation.post-thread', { threadID, message: 'Wear goggles.' });

  const input = {
    threadID,
    membershipID: field.id('conversation.membership').parse(joined.membershipID),
  };

  const preview = await ctx.owner.act('conversation.read-removal-preview', input);
  const removed = await ctx.owner.act('conversation.remove-agent', input);

  expect(pickDoneValue(preview)).toStrictEqual({
    ...input,
    agentID: 'second-agent',
    pendingActions: 1,
    stoppedTriggers: [],
  });

  expect(pickDoneValue(removed)).toStrictEqual({
    ...input,
    membershipVersion: 3,
    joined: false,
    stoppedTriggers: [],
  });

  expect(ctx.stopped).toStrictEqual([guest]);

  const questionsResult = await ctx.owner.act('kernel.questions', { state: 'open' });

  const questions = pickDoneValue(questionsResult);

  expect(questions).toHaveLength(1);
});

test('it refuses a removal of the last participant and a removal by a departed membership ID', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const first = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readParticipation(tx.wired, threadID),
  );

  invariant(first !== null);

  const joinedResult = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
  });

  const joined = pickDoneValue(joinedResult);

  const stale = {
    threadID,
    membershipID: field.id('conversation.membership').parse(joined.membershipID),
  };

  await ctx.owner.act('conversation.remove-agent', stale);

  const previous = await ctx.owner.act('conversation.remove-agent', stale);

  const last = await ctx.owner.act('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(first.membershipID),
  });

  expect(previous).toMatchObject({ kind: 'refused', refusal: { kind: 'stale-membership' } });
  expect(last).toMatchObject({ kind: 'refused', refusal: { kind: 'last-participant' } });
});

test('it preserves the departing original membership and opens a fresh inbox on rejoin', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const original = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readParticipation(tx.wired, threadID),
  );

  invariant(original !== null);

  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'second-agent' });

  await ctx.owner.act('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(original.membershipID),
  });

  await ctx.reopen();
  await ctx.owner.act('conversation.add-agent', { threadID, agentID: original.agentID });

  const memberships = await ctx.host.read(ctx.feature, async (tx) => ({
    departed: await ctx.ordinary.readParticipation(tx.wired, threadID),
    historical: await ctx.ordinary.readParticipation(tx.wired, threadID, 'historical'),
    current: await ctx.ordinary.resolveParticipant(tx.wired, {
      threadID,
      agentID: original.agentID,
    }),
  }));

  invariant(memberships.current !== null);

  expect(memberships.departed).toBeNull();
  expect(memberships.historical).toStrictEqual(original);
  expect(memberships.current).toMatchObject({ threadID, agentID: original.agentID });
  expect(memberships.current.inboxID).not.toBe(original.inboxID);
  expect(memberships.current.membershipID).not.toBe(original.membershipID);
});

test('it resolves an inbox from file provenance to its public thread for the signed-in reader', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Read the planting record');

  const direct = await ctx.owner.act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(opening.threadID),
  });

  const page = pickDoneValue(direct);
  const [participant] = page.thread.participants;

  invariant(participant !== undefined, 'the thread has an inbox');

  const fromInbox = await ctx.owner.act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(participant.inboxID),
  });

  expect(pickDoneValue(fromInbox)).toStrictEqual(page);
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

  const deliveries = await ctx.readDeliveries();

  expect(deliveries.map((one) => one.messageID)).toStrictEqual([
    opening.messageID,
    pickDoneValue(first).messageID,
  ]);
});

test('it stores a capped cross-thread post and only the intended inbox can hydrate it', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Garden notes');

  const guest = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.resolveParticipant(tx.wired, {
      threadID: opening.threadID,
      agentID: 'second-agent',
    }),
  );

  invariant(guest !== null);

  await ctx.asGuest(guest).actByName('conversation.post-thread', {
    threadID: CONVERSATION_THREAD_ID,
    message: 'Which tray do I use?',
  });

  await ctx.host.runWorker('threads.conversation-1');

  const sent = await ctx.asAssistant(CONVERSATION_THREAD_ID).actByName('conversation.post-thread', {
    threadID: opening.threadID,
    message: 'Use the shallow tray',
    replyTo: opening.messageID,
  });

  invariant(sent.kind === 'done');

  const post = schemas.receiptSchema.parse(pickDoneValue(sent));

  expect(post).toMatchObject({ wakes: false, wakeLimitReached: true });

  const deliveries = await ctx.readDeliveries();

  const delivered = deliveries.at(-1);

  invariant(delivered !== undefined);

  const messages = await ctx.host.read(ctx.feature, async (tx) => ({
    target: await ctx.ordinary.readMessage(tx.wired, {
      messageID: post.messageID,
      inboxID: delivered.inboxID,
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
      sourceInboxID: CONVERSATION_THREAD_ID,
      sourceActionID: sent.actionID,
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

  ctx.files.missingWithoutRecipients = 'missing-file';

  const post = await ctx.asAssistant(CONVERSATION_THREAD_ID).actByName('conversation.post-thread', {
    threadID: CONVERSATION_THREAD_ID,
    message: 'See the sketch',
    files: ['missing-file'],
  });

  expect(post).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-file', fileID: 'missing-file' },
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

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toMatchObject([{ wakes: true, wakeChain: 'reset' }]);

  const [delivered] = deliveries;

  invariant(delivered !== undefined);

  const query = { inboxID: delivered.inboxID, messageID: delivered.messageID };

  const message = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readMessage(tx.wired, query),
  );

  expect(message).toMatchObject({
    scheduleID: 'schedule-1',
    author: { kind: 'agent', agentID: 'first-agent' },
    originThreadID: CONVERSATION_THREAD_ID,
    sourceInboxID: null,
    sourceActionID: null,
  });
});

test("it posts a trigger's note to the thread participants and keeps its due time", async () => {
  const ctx = await setupTest();

  const note = {
    key: 'note-1/1800000000000',
    threadID: CONVERSATION_THREAD_ID,
    note: 'Check the greenhouse vents',
    setBy: 'Aster',
    words: 'The time came.',
    hearers: [CONVERSATION_THREAD_ID],
    wake: true as const,
    dueAtMs: 1_800_000_000_000,
  };

  await ctx.host.write(ctx.feature, (tx) => ctx.ordinary.writeTriggerNote(tx.wired, note));

  const query = { threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID) };

  const read = await ctx.owner.act('conversation.read-thread', query);

  const page = pickDoneValue(read);

  expect(page.messages[0]).toMatchObject({ visibility: 'transcript' });

  const historyRead = await ctx.owner.act('conversation.history', query);

  const history = pickDoneValue(historyRead);

  expect(history.items[0]).not.toHaveProperty('visibility');
  expect(history.items[0]?.text).toContain(note.note);

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toMatchObject([
    {
      inboxID: CONVERSATION_THREAD_ID,
      dueAtMs: 1_800_000_000_000,
      wakes: true,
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

test('it reads who left a thread by the ID of an inbox in it', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Sort the seed tins');

  const threadID = schemas.threadIDInput.parse(opening.threadID);

  const added = await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'third-agent' });

  const membershipID = field.id('conversation.membership').parse(pickDoneValue(added).membershipID);

  await ctx.owner.act('conversation.remove-agent', { threadID, membershipID });

  const direct = await ctx.owner.act('conversation.read-thread', { threadID });

  const page = pickDoneValue(direct);
  const [participant] = page.thread.participants;

  invariant(participant !== undefined && participant.inboxID !== opening.threadID);

  const fromInbox = await ctx.owner.act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(participant.inboxID),
  });

  expect(pickDoneValue(fromInbox)).toStrictEqual(page);
  expect(page.departedParticipants).toMatchObject([{ membershipID, agentID: 'third-agent' }]);
});

test('it wakes nobody for a post that only a retired agent could read', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Sort the seed tins');

  ctx.retired.add('second-agent');

  const sent = await ctx.owner.act('conversation.send', {
    threadID: schemas.threadIDInput.parse(opening.threadID),
    message: 'Label the lids',
    membershipVersion: 1,
  });

  const deliveries = await ctx.readDeliveries();

  expect(pickDoneValue(sent)).toMatchObject({ wakes: false });
  expect(deliveries.map((one) => one.messageID)).toStrictEqual([opening.messageID]);
});

test('it wakes nobody for a reply that only a retired agent could read', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'second-agent' });

  const audience = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readAudience(tx.wired, threadID),
  );

  invariant(audience !== null);

  ctx.retired.add('second-agent');

  const reply = await ctx.host.write(ctx.feature, (tx) =>
    ctx.ordinary.writeReply(tx.wired, {
      inboxID: threadID,
      key: 'only-reply',
      sourceMessageID: 'native-reply',
      model: 'local-test',
      text: 'The lids are labelled.',
      audienceMembershipIDs: audience.participants.map((participant) => participant.membershipID),
    }),
  );

  const deliveries = await ctx.readDeliveries();

  expect(reply).toMatchObject({ wakes: false });
  expect(deliveries).toStrictEqual([]);
});

test("it wakes nobody for a trigger's note that only a retired agent could read", async () => {
  const ctx = await setupTest();

  ctx.retired.add('first-agent');

  await ctx.host.write(ctx.feature, (tx) =>
    ctx.ordinary.writeTriggerNote(tx.wired, {
      key: 'note-2/1800000000000',
      threadID: CONVERSATION_THREAD_ID,
      note: 'Air the shed',
      setBy: 'Aster',
      words: 'The time came.',
      hearers: [CONVERSATION_THREAD_ID],
      wake: true,
      dueAtMs: 1_800_000_000_000,
    }),
  );

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);

  const read = await ctx.owner.act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
  });

  expect(pickDoneValue(read).messages[0]).toMatchObject({ visibility: 'transcript' });
});

test('it keeps the last agent that can take a turn beside a retired one, which can go', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const added = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
  });

  const first = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readParticipation(tx.wired, threadID),
  );

  invariant(first !== null);

  ctx.retired.add('second-agent');

  const membershipIDs = [first.membershipID, pickDoneValue(added).membershipID].map((id) =>
    field.id('conversation.membership').parse(id),
  );

  const removals: unknown[] = [];

  for (const membershipID of membershipIDs) {
    const removal = await ctx.owner.act('conversation.remove-agent', { threadID, membershipID });

    removals.push(removal);
  }

  expect(removals).toMatchObject([
    { kind: 'refused', refusal: { kind: 'last-participant' } },
    { kind: 'done', value: { joined: false } },
  ]);
});

test('it removes a retired agent from a thread whose agents are all retired', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const added = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'second-agent',
  });

  ctx.retired.add('first-agent');
  ctx.retired.add('second-agent');

  const removal = await ctx.owner.act('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(pickDoneValue(added).membershipID),
  });

  expect(removal).toMatchObject({ kind: 'done', value: { joined: false } });
});

test.each([
  { operation: 'conversation.post', input: { text: 'Are you there?' }, kind: 'agent-left' },
  { operation: 'conversation.retry', input: { threadID: 'conversation' }, kind: 'several-agents' },
])(
  'it refuses $operation once two agents replaced the original, and writes nothing',
  async (row) => {
    const ctx = await setupTest();

    const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

    const original = await ctx.host.read(ctx.feature, (tx) =>
      ctx.ordinary.readParticipation(tx.wired, threadID),
    );

    invariant(original !== null);

    await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'second-agent' });
    await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'third-agent' });

    await ctx.owner.act('conversation.remove-agent', {
      threadID,
      membershipID: field.id('conversation.membership').parse(original.membershipID),
    });

    const before = await ctx.readWritten();
    const result = await ctx.owner.actByName(row.operation, row.input);
    const after = await ctx.readWritten();

    expect(result).toMatchObject({ kind: 'refused', refusal: { kind: row.kind } });
    expect(after).toStrictEqual(before);
  },
);

test.each([
  { operation: 'conversation.post', input: { text: 'Are you there?' } },
  { operation: 'conversation.retry', input: { threadID: 'conversation' } },
  { operation: 'conversation.start-fresh', input: { threadID: 'conversation' } },
])('it refuses $operation once the original agent is retired, and writes nothing', async (row) => {
  const ctx = await setupTest();

  ctx.retired.add('first-agent');

  const before = await ctx.readWritten();
  const result = await ctx.owner.actByName(row.operation, row.input);
  const after = await ctx.readWritten();

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'agent-left' } });
  expect(after).toStrictEqual(before);
});

test('it starts every current agent fresh once the original left, and shows one line', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const original = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readParticipation(tx.wired, threadID),
  );

  invariant(original !== null);

  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'second-agent' });
  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'third-agent' });

  await ctx.owner.act('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(original.membershipID),
  });

  const started = await ctx.owner.act('conversation.start-fresh', { threadID });
  const log = await ctx.host.readOpenedLog();
  const read = await ctx.owner.act('conversation.read-thread', { threadID });

  const page = pickDoneValue(read);

  expect({
    started: started.kind,
    cleared: log
      .filter((event) => event.envelope.kind === 'agent.cleared')
      .map((event) => event.envelope.subject.id)
      .toSorted(),
    lines: page.messages.filter((message) => message.state === 'fresh-start').length,
  }).toStrictEqual({
    started: 'done',
    cleared: page.thread.participants.map((participant) => participant.inboxID).toSorted(),
    lines: 1,
  });
});

test('it wakes the one agent left when you retry after the original left', async () => {
  const ctx = await setupTest();

  const threadID = schemas.threadIDInput.parse(CONVERSATION_THREAD_ID);

  const original = await ctx.host.read(ctx.feature, (tx) =>
    ctx.ordinary.readParticipation(tx.wired, threadID),
  );

  invariant(original !== null);

  await ctx.owner.act('conversation.add-agent', { threadID, agentID: 'second-agent' });

  await ctx.owner.act('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(original.membershipID),
  });

  const retried = await ctx.owner.act('conversation.retry', { threadID });
  const log = await ctx.host.readOpenedLog();
  const read = await ctx.owner.act('conversation.read-thread', { threadID });

  const [left] = pickDoneValue(read).thread.participants;
  const asked = log.filter((event) => event.envelope.clear['type'] === 'conversation.retried');

  expect(retried).toMatchObject({ kind: 'done' });

  expect(asked.map((event) => event.envelope)).toMatchObject([
    { clear: { threadID: left?.inboxID, wakes: true } },
  ]);
});

test("it posts a feature's report once, to every agent in the thread, and wakes only those named", async () => {
  const ctx = await setupTest();
  const opened = await ctx.open('The gutter drips.');

  const threadID = schemas.threadIDInput.parse(opened.threadID);

  const added = await ctx.owner.act('conversation.add-agent', {
    threadID,
    agentID: 'first-agent',
    share: [],
  });

  pickDoneValue(added);

  const readBefore = await ctx.owner.act('conversation.read-thread', { threadID });

  const before = pickDoneValue(readBefore);

  const earlier = await ctx.readDeliveries();

  const named = before.thread.participants.find((each) => each.agentID === 'first-agent');

  invariant(named !== undefined, 'the first agent joined');

  const post = {
    key: 'shed-1/report',
    threadID: opened.threadID,
    feature: 'shed',
    text: 'The gutter is fixed.',
    about: { type: 'shed.visit', id: 'visit-1' },
    wakeInboxIDs: [named.inboxID],
  };

  await ctx.host.write(ctx.feature, (tx) => ctx.ordinary.postFeatureMessage(tx.wired, post));
  await ctx.host.write(ctx.feature, (tx) => ctx.ordinary.postFeatureMessage(tx.wired, post));

  const readAfter = await ctx.owner.act('conversation.read-thread', { threadID });

  const after = pickDoneValue(readAfter);

  const all = await ctx.readDeliveries();

  const deliveries = all.slice(earlier.length);
  const reports = after.messages.filter((message) => message.about !== undefined);

  expect({
    reports,
    deliveries: deliveries
      .map((delivery) => ({ inboxID: delivery.inboxID, wakes: delivery.wakes }))
      .toSorted((left, right) => left.inboxID.localeCompare(right.inboxID)),
  }).toStrictEqual({
    reports: [
      expect.objectContaining({
        author: { kind: 'feature', feature: 'shed' },
        text: 'The gutter is fixed.',
        about: { type: 'shed.visit', id: 'visit-1' },
      }),
    ],
    deliveries: after.thread.participants
      .map((each) => ({ inboxID: each.inboxID, wakes: each.inboxID === named.inboxID }))
      .toSorted((left, right) => left.inboxID.localeCompare(right.inboxID)),
  });

  expect(reports[0]).not.toHaveProperty('visibility');
});

test('it keeps the heartbeat of a thread through a rebuild without moving it in the list', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Mark the row.');
  const later = await ctx.open('Weigh the crop.');

  const threadID = schemas.threadIDInput.parse(opening.threadID);

  const set = await ctx.owner.act('conversation.set-heartbeat', { threadID, minutes: 15 });
  const page = await ctx.owner.act('conversation.list', {});
  const restarted = await ctx.restartRebuilt();
  const rebuilt = await restarted.host.capability().act('conversation.read-thread', { threadID });

  expect(set.kind).toBe('done');

  expect(pickDoneValue(page).items.slice(0, 2)).toMatchObject([
    { threadID: later.threadID, heartbeatMinutes: null },
    { threadID, heartbeatMinutes: 15 },
  ]);

  expect(pickDoneValue(rebuilt).thread.heartbeatMinutes).toBe(15);
});

test('it records a heartbeat once, however often you set the same one', async () => {
  const ctx = await setupTest();
  const opening = await ctx.open('Mark the row.');

  const threadID = schemas.threadIDInput.parse(opening.threadID);

  await ctx.owner.act('conversation.set-heartbeat', { threadID, minutes: null });
  await ctx.owner.act('conversation.set-heartbeat', { threadID, minutes: 15 });
  await ctx.owner.act('conversation.set-heartbeat', { threadID, minutes: 15 });
  await ctx.owner.act('conversation.set-heartbeat', { threadID, minutes: null });

  const written = await ctx.readWritten();

  expect(written.filter((kind) => kind === ORDINARY_KINDS.heartbeatChanged)).toHaveLength(2);
});

test('it refuses a heartbeat for a thread that does not exist', async () => {
  const ctx = await setupTest();

  const set = await ctx.owner.act('conversation.set-heartbeat', {
    threadID: field.id('conversation.thread').parse('missing-thread'),
    minutes: 15,
  });

  expect(set).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-thread' } });
});
