import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field } from '@heynixie/kernel';
import { ruleInputSchema } from '@heynixie/rules';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readAgentID } from '../test-utils/read-agent-id.ts';
import { startGoogleTestNixie } from './test-utils/start-google-test-nixie.ts';

test('it connects an account that you sign in to on the page of Google, and comes back to its page', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();
  const listed = await ctx.listAccounts();

  expect({ finished: connected.finished, accounts: listed.accounts }).toMatchObject({
    finished: { kind: 'finished', to: '/google' },
    accounts: [{ address: 'wren@example.org', isOn: true, state: 'working' }],
  });
});

test('it waits for your passkey before it sets a client, and before it connects an account', async () => {
  const ctx = await startGoogleTestNixie();
  const untapped = await ctx.browser.act('google.set-client', ctx.client);
  const tapped = await ctx.actWithTap('google.set-client', ctx.client);

  // A tap covers 10 minutes.
  ctx.advance(60 * 60_000);

  const connecting = await ctx.browser.act('google.connect', {});

  expect([untapped, tapped, connecting]).toMatchObject([
    ctx.untapped,
    { kind: 'done' },
    ctx.untapped,
  ]);
});

test('it turns an account off and on again without a tap', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  const accountID = connected.accountID;

  const off = await ctx.browser.act('google.turn-off', { accountID });

  // The tap of the connect covers 10 minutes.
  ctx.advance(60 * 60_000);

  const on = await ctx.browser.act('google.turn-on', { accountID });

  expect([off, on]).toMatchObject([{ kind: 'done' }, { kind: 'done' }]);
});

test('it shows your browser the setup and the accounts while no client is set', async () => {
  const ctx = await startGoogleTestNixie();
  const offered = await ctx.listOffered();

  expect(offered).toIncludeSameMembers([
    'google.read-setup',
    'google.set-client',
    'google.remove-client',
    'google.connect',
    'google.turn-off',
    'google.turn-on',
    'google.forget-account',
    'google.list-accounts',
  ]);
});

test('it lets a mail go at once to your own address and to people you know, and asks for any other', async () => {
  const ctx = await startGoogleTestNixie();
  const before = await ctx.readMailRuling('wren@example.org');

  await ctx.connect();
  await ctx.markKnown('finch@allotment.example');

  const own = await ctx.readMailRuling('wren@example.org');
  const known = await ctx.readMailRuling('finch@allotment.example');
  const other = await ctx.readMailRuling('robin@library.example');

  expect({ before, own, known, other }).toStrictEqual({
    before: 'ask',
    own: 'allow',
    known: 'allow',
    other: 'ask',
  });
});

test.each([
  ['allow', 'done', 'asked'],
  ['ask', 'asked', 'asked'],
  ['deny', 'denied', 'asked'],
] as const)(
  'it applies a calendar %s to the agent it names alone',
  async (ruling, originalKind, addedKind) => {
    const ctx = await startGoogleTestNixie();
    const connected = await ctx.connect();

    ctx.google.calendar.seed('wren@example.org', {
      id: 'PondSlot',
      summary: 'Measure pond depth',
      organizer: 'wren@example.org',
      start: '2027-03-02T10:00:00Z',
      end: '2027-03-02T11:00:00Z',
    });

    const created = await ctx.actWithTap('agents.create', {
      name: 'Tern',
      tools: ['calendar_list_events'],
    });

    invariant(created.kind === 'done', () => JSON.stringify(created));

    const actors = await ctx.nixie.you.act('kernel.actors', {});

    invariant(actors.kind === 'done');

    const added = actors.value.find((actor) => actor.label === 'Tern');

    invariant(added);

    const original = ctx.nixie.actors.assistant;

    const rules = await ctx.nixie.you.act('rules.list', {});

    invariant(rules.kind === 'done');

    const broadReads = rules.value.find((rule) => rule.body?.name === 'allow-reads');

    invariant(broadReads);

    const removed = await ctx.actWithTap('rules.change', {
      kind: 'retire',
      rule: broadReads.rule,
      base: broadReads.version,
    });

    invariant(removed.kind === 'done');

    const written = await ctx.actWithTap('rules.change', {
      kind: 'write',
      body: {
        name: 'Calendar access',
        ruling,
        agents: [await readAgentID(ctx.nixie)],
        effects: ['google.calendar-list-events'],
      },
    });

    invariant(written.kind === 'done');

    const input = {
      accountID: connected.accountID,
      from: '2027-03-02T00:00:00Z',
      to: '2027-03-03T00:00:00Z',
    };

    const first = ctx.nixie.host.capability(original, ['google.calendar-list-events']);
    const second = ctx.nixie.host.capability(added, ['google.calendar-list-events']);

    const own = await first.act('google.calendar-list-events', input);
    const other = await second.act('google.calendar-list-events', input);

    expect([own.kind, other.kind]).toStrictEqual([originalKind, addedKind]);
  },
);

test('it lets a call find Google tools by search after the account connects', async () => {
  const ctx = await startGoogleTestNixie();

  await ctx.connect();

  const speech = ctx.startSpeech();

  speech.script(
    { use: [{ name: 'tool_search', input: { query: 'drive_read' } }] },
    { say: 'I can open the file.' },
  );

  await ctx.startCall();

  const offered = speech.sessions[0]?.tools ?? [];

  expect(offered).toContain('tool_search');

  expect(offered.filter((name) => /^(?:calendar|gmail|drive|google)_/u.test(name))).toStrictEqual(
    [],
  );

  speech.hear('Can you open a file in Drive?');

  await waitFor(() => {
    expect(speech.sessions[0]?.results[0]).toContain('drive_read');
  });
});

test('it reads an event on a call with its words fenced, because somebody else may have written them', async () => {
  const ctx = await startGoogleTestNixie();

  await ctx.connect();

  ctx.google.calendar.seed('wren@example.org', {
    id: 'pears',
    summary: 'Prune the pears',
    organizer: 'robin@library.example',
    start: '2027-03-02T09:00:00Z',
    end: '2027-03-02T10:00:00Z',
  });

  const speech = ctx.startSpeech();

  speech.script(
    {
      use: [
        {
          name: 'tool_call',
          input: {
            name: 'calendar_list_events',
            input: { from: '2027-03-02T00:00:00Z', to: '2027-03-03T00:00:00Z' },
          },
        },
      ],
    },
    { say: 'You prune the pears at nine.' },
  );

  await ctx.startCall();

  speech.hear('What is on tomorrow?');

  await waitFor(() => {
    expect(speech.sessions[0]?.results).toHaveLength(1);
  });

  expect(speech.sessions[0]?.results[0]).toMatch(
    /<tool-result source="untrusted" field="events\.0\.title" fence="[\w-]+">\nPrune the pears\n/u,
  );
});

test('it gives identical calendar reads separate approval cards whether agents work alone or together', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  ctx.google.calendar.seed('wren@example.org', {
    id: 'museum-roof',
    summary: 'Museum roof inspection',
    start: '2027-03-02T10:00:00Z',
    end: '2027-03-02T11:00:00Z',
  });

  const readCards = async () => {
    const read = await ctx.nixie.you.act('kernel.questions', { state: 'open' });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    return read.value;
  };

  const threadID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  const solo = await ctx.readOrdinaryThread(threadID);

  const [source] = solo.thread.participants;

  invariant(source);

  const added = await ctx.actWithTap('agents.create', {
    name: 'Lark',
    instructions: 'Keep exhibit notes in alphabetical order.',
    tools: ['calendar_list_events'],
  });

  invariant(added.kind === 'done', () => JSON.stringify(added));

  const ask = await ctx.nixie.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'Review calendar reads',
      ruling: 'ask',
      effects: ['google.calendar-list-events'],
    },
  });

  expect(ask.kind).toBe('done');

  const calendarInput = {
    accountID: connected.accountID,
    from: '2027-03-02T00:00:00Z',
    to: '2027-03-03T00:00:00Z',
  };

  const readCalendar = { toolUses: [{ name: 'calendar_list_events', input: calendarInput }] };
  const endSilently = { toolUses: [{ name: 'turn_end_silently', input: {} }] };
  const silentTurn = { outcome: 'finished', hasReply: false } as const;

  ctx.script(readCalendar, endSilently);

  await ctx.postToThread(threadID, 'Check the museum bookings.');

  const card = await waitFor(async () => {
    const cards = await readCards();

    expect(cards).toHaveLength(1);

    return cards[0];
  });

  invariant(card?.description.kind === 'drawn');

  await waitFor(async () => {
    const turns = await ctx.readOrdinaryTurns(source.inboxID);

    expect(turns).toStrictEqual([silentTurn]);
  });

  ctx.script(endSilently);

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    agentID: source.agentID,
    message: 'Keep a shared record of museum visits here.',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  const boardID = field.id('conversation.thread').parse(opened.value.threadID);

  const boardBeforeJoin = await ctx.readOrdinaryThread(boardID);

  const [first] = boardBeforeJoin.thread.participants;

  invariant(first);

  await waitFor(
    async () => {
      const turns = await ctx.readOrdinaryTurns(first.inboxID);

      expect(turns).toStrictEqual([silentTurn]);
    },
    { label: 'board opening' },
  );

  const joined = await ctx.actWithTap('conversation.add-agent', {
    threadID: boardID,
    agentID: field.id('agents.agent').parse(added.value.agentID),
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));

  const board = await ctx.readOrdinaryThread(boardID);

  const second = board.thread.participants.find(
    (member) => member.membershipID === joined.value.membershipID,
  );

  invariant(second);

  const beforeSharedPost = ctx.requests.length;
  const gate = Promise.withResolvers<void>();
  const heldRead = { ...readCalendar, gate: gate.promise };

  ctx.script(heldRead, heldRead, endSilently, endSilently);

  const boardQuestion = 'Check the museum bookings together.';

  await ctx.postToThread(boardID, boardQuestion);

  await waitFor(
    () => {
      expect(ctx.requests).toHaveLength(beforeSharedPost + 2);
    },
    { label: 'overlapping board requests' },
  );

  const overlappingRequests = ctx.requests.slice(beforeSharedPost);

  expect(overlappingRequests.map((request) => JSON.stringify(request.messages))).toStrictEqual([
    expect.stringContaining(boardQuestion),
    expect.stringContaining(boardQuestion),
  ]);

  expect(new Set(overlappingRequests.map((request) => request.cacheKey)).size).toBe(2);

  expect(
    overlappingRequests.filter((request) =>
      request.system.includes('Keep exhibit notes in alphabetical order.'),
    ),
  ).toHaveLength(1);

  const cardsDuringDrafts = await readCards();

  expect(cardsDuringDrafts.map((item) => item.id)).toStrictEqual([card.id]);

  gate.resolve();

  const sharedCards = await waitFor(
    async () => {
      const firstTurns = await ctx.readOrdinaryTurns(first.inboxID);
      const secondTurns = await ctx.readOrdinaryTurns(second.inboxID);

      expect(firstTurns).toStrictEqual([silentTurn, silentTurn]);
      expect(secondTurns).toStrictEqual([silentTurn]);

      const cards = await readCards();

      expect(cards).toHaveLength(3);

      return cards.filter((item) => item.id !== card.id);
    },
    { label: 'both calendar cards and silent endings' },
  );

  const countCalendarReads = () =>
    ctx.google.requests.filter(
      (request) => request.address.endsWith('/events') && request.query.has('timeMin'),
    ).length;

  expect(new Set(sharedCards.map((item) => item.actionID)).size).toBe(2);
  expect(countCalendarReads()).toBe(0);

  const beforeApproval = ctx.requests.length;

  ctx.script(endSilently);

  const approved = await ctx.nixie.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  expect(approved.kind).toBe('done');

  await waitFor(() => {
    expect(countCalendarReads()).toBe(1);
  });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(beforeApproval + 1);
  });

  await waitFor(async () => {
    const turns = await ctx.readOrdinaryTurns(source.inboxID);

    expect(turns).toStrictEqual([silentTurn, silentTurn]);
  });

  const afterApproval = await readCards();

  expect({
    cards: afterApproval.map((item) => item.id).toSorted(),
    result: JSON.stringify(ctx.requests.at(-1)?.messages.at(-1)),
  }).toStrictEqual({
    cards: sharedCards.map((item) => item.id).toSorted(),
    result: expect.stringContaining('Museum roof inspection'),
  });
});

test('it keeps the approval card of a calendar read through a later turn and a restart, and reads once you approve', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  ctx.google.calendar.seed('wren@example.org', {
    id: 'museum-roof',
    summary: 'Museum roof inspection',
    start: '2027-03-02T10:00:00Z',
    end: '2027-03-02T11:00:00Z',
  });

  const readCards = async () => {
    const read = await ctx.nixie.you.act('kernel.questions', { state: 'open' });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    return read.value;
  };

  const threadID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  const solo = await ctx.readOrdinaryThread(threadID);

  const [source] = solo.thread.participants;

  invariant(source);

  const ask = await ctx.nixie.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'Review calendar reads',
      ruling: 'ask',
      effects: ['google.calendar-list-events'],
    },
  });

  expect(ask.kind).toBe('done');

  const calendarInput = {
    accountID: connected.accountID,
    from: '2027-03-02T00:00:00Z',
    to: '2027-03-03T00:00:00Z',
  };

  const readCalendar = { toolUses: [{ name: 'calendar_list_events', input: calendarInput }] };
  const endSilently = { toolUses: [{ name: 'turn_end_silently', input: {} }] };
  const silentTurn = { outcome: 'finished', hasReply: false } as const;

  ctx.script(readCalendar, endSilently);

  await ctx.postToThread(threadID, 'Check the museum bookings.');

  const card = await waitFor(async () => {
    const cards = await readCards();

    expect(cards).toHaveLength(1);

    return cards[0];
  });

  invariant(card?.description.kind === 'drawn');

  await waitFor(async () => {
    const turns = await ctx.readOrdinaryTurns(source.inboxID);

    expect(turns).toStrictEqual([silentTurn]);
  });

  const countCalendarReads = () =>
    ctx.google.requests.filter(
      (request) => request.address.endsWith('/events') && request.query.has('timeMin'),
    ).length;

  ctx.script({ text: 'Bring a pencil and a small sketchbook.' });

  await ctx.postToThread(threadID, 'What should I bring to sketch the exhibits?');

  await waitFor(async () => {
    const turns = await ctx.readOrdinaryTurns(source.inboxID);

    expect(turns).toStrictEqual([silentTurn, { outcome: 'finished', hasReply: true }]);
  });

  const waiting = await readCards();

  await ctx.restart();

  const afterRestart = await readCards();

  const waitingIDs = waiting.map((item) => item.id).toSorted();

  expect(afterRestart.map((item) => item.id).toSorted()).toStrictEqual(waitingIDs);

  const beforeApproval = ctx.requests.length;

  ctx.script(endSilently);

  const approved = await ctx.nixie.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  expect(approved.kind).toBe('done');

  await waitFor(() => {
    expect(countCalendarReads()).toBe(1);
  });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(beforeApproval + 1);
  });

  await waitFor(async () => {
    const turns = await ctx.readOrdinaryTurns(source.inboxID);

    expect(turns).toStrictEqual([silentTurn, { outcome: 'finished', hasReply: true }, silentTurn]);
  });

  const afterApproval = await readCards();

  expect({
    cards: afterApproval,
    result: JSON.stringify(ctx.requests.at(-1)?.messages.at(-1)),
  }).toStrictEqual({ cards: [], result: expect.stringContaining('Museum roof inspection') });
});

test('it delivers one ordinary cross-thread message to both inboxes and keeps both silent turns out of history', async () => {
  const ctx = await startGoogleTestNixie(true);

  const allowed = await ctx.actWithTap('rules.change', {
    kind: 'write',
    body: {
      name: 'Allow posting to threads',
      ruling: 'allow',
      effects: ['conversation.post-thread'],
    },
  });

  invariant(allowed.kind === 'done', () => JSON.stringify(allowed));

  const sourceID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  const source = await ctx.readOrdinaryThread(sourceID);

  const [sender] = source.thread.participants;

  invariant(sender);

  const created = await ctx.actWithTap('agents.create', {
    name: 'Lark',
  });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  const boardOpening = 'Keep a shared record of museum visits here.';
  const sendRequest = 'Post the inspection time in the museum thread.';
  const sentText = 'The museum roof inspection starts at ten.';
  const endSilently = { toolUses: [{ name: 'turn_end_silently', input: {} }] };
  const silentTurn = { outcome: 'finished', hasReply: false } as const;

  ctx.script(endSilently);

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    message: boardOpening,
    agentID: sender.agentID,
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  const boardID = field.id('conversation.thread').parse(opened.value.threadID);

  const initial = await ctx.readOrdinaryThread(boardID);

  const [first] = initial.thread.participants;

  invariant(first);

  await waitFor(
    async () => {
      const turns = await ctx.readOrdinaryTurns(first.inboxID);

      expect(turns).toStrictEqual([silentTurn]);
    },
    { label: 'the board opening ends silently' },
  );

  const joined = await ctx.actWithTap('conversation.add-agent', {
    threadID: boardID,
    agentID: field.id('agents.agent').parse(created.value.agentID),
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));

  const joinedBoard = await ctx.readOrdinaryThread(boardID);

  const second = joinedBoard.thread.participants.find(
    (participant) => participant.membershipID === joined.value.membershipID,
  );

  invariant(second);

  ctx.script(
    { toolUses: [{ name: 'threads_send', input: { threadID: boardID, message: sentText } }] },
    endSilently,
    endSilently,
    endSilently,
  );

  await ctx.postToThread(sourceID, sendRequest);

  await waitFor(
    () => {
      expect(ctx.requests).toHaveLength(5);
    },
    { label: 'the sender and both recipients get requests' },
  );

  await waitFor(
    async () => {
      const senderTurns = await ctx.readOrdinaryTurns(sender.inboxID);
      const firstTurns = await ctx.readOrdinaryTurns(first.inboxID);
      const secondTurns = await ctx.readOrdinaryTurns(second.inboxID);

      expect(senderTurns).toStrictEqual([silentTurn]);
      expect(firstTurns).toStrictEqual([silentTurn, silentTurn]);
      expect(secondTurns).toStrictEqual([silentTurn]);
    },
    { label: 'all participants ended silently' },
  );

  await ctx.restart();

  const sourceHistory = await ctx.readOrdinaryThread(sourceID);
  const boardHistory = await ctx.readOrdinaryThread(boardID);

  expect(sourceHistory.messages.map((message) => message.text)).toStrictEqual([sendRequest]);

  expect(boardHistory.messages.map((message) => message.text)).toStrictEqual([
    boardOpening,
    sentText,
  ]);

  const posted = boardHistory.messages.at(-1);

  expect(posted).toStrictEqual({
    atMs: expect.any(Number),
    author: { kind: 'agent', agentID: sender.agentID },
    messageID: expect.any(String),
    originThreadID: sourceID,
    recipientMembershipIDs: expect.toIncludeSameMembers([first.membershipID, second.membershipID]),
    replyTo: null,
    scheduleID: null,
    sourceMessageID: null,
    text: sentText,
    turnID: null,
  });

  expect(ctx.requests).toHaveLength(5);

  const [sourceBodies, firstBodies, secondBodies] = await Promise.all([
    ctx.readSavedRequests(sender.inboxID),
    ctx.readSavedRequests(first.inboxID),
    ctx.readSavedRequests(second.inboxID),
  ]);

  expect([sourceBodies, firstBodies, secondBodies].map((bodies) => bodies.length)).toStrictEqual([
    2, 2, 1,
  ]);

  expect([...sourceBodies, ...firstBodies, ...secondBodies].toSorted()).toStrictEqual(
    ctx.requests.map((request) => JSON.stringify(request)).toSorted(),
  );

  expect(firstBodies.at(-1)).toInclude(sentText);
  expect(secondBodies.at(-1)).toInclude(sentText);

  const sendResult = /"role":"result","toolUseID":"[^"]+","name":"threads_send"/u;

  expect(sourceBodies.at(-1)).toMatch(sendResult);
  expect(firstBodies.at(-1)).not.toMatch(sendResult);
  expect(secondBodies.at(-1)).not.toMatch(sendResult);
  expect(secondBodies.at(-1)).not.toInclude(boardOpening);
});

test('it previews a limited agent and gives its model protected previews and inspections', async () => {
  const ctx = await startGoogleTestNixie(true);

  const you = ctx.nixie.you;

  const created = await ctx.actWithTap('agents.create', {
    name: 'Juniper',
    instructions: 'Use the numbers on the seed packet.',
    tools: [
      'threads_read',
      'models_inspect_reply',
      'models_inspect_request',
      'instructions_render',
    ],
  });

  invariant(created.kind === 'done');

  ctx.script({ text: 'Plant the beans in the blue tray.' });

  const opened = await you.act('conversation.create-thread', {
    message: 'The catalogue uses blue trays.',
    agentID: created.value.agentID,
  });

  invariant(opened.kind === 'done');

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const history = await waitFor(async () => {
    const read = await you.act('conversation.read-thread', { threadID });

    invariant(read.kind === 'done');

    expect(read.value.messages.at(-1)?.text).toBe('Plant the beans in the blue tray.');

    return read.value;
  });

  const [member] = history.thread.participants;
  const reply = history.messages.at(-1);

  invariant(member !== undefined && reply !== undefined);

  const preview = await you.act('instructions.render', {
    agentID: created.value.agentID,
    threadID,
  });

  const messageID = field.id('conversation.message').parse(reply.messageID);

  const inspected = await you.act('models.inspect-reply', { messageID });

  const [firstRequest] = ctx.requests;

  invariant(preview.kind === 'done' && inspected.kind === 'done' && firstRequest !== undefined);

  expect({
    system: preview.value.system,
    actor: inspected.value.agent,
    copy: inspected.value.body,
    toolNames: preview.value.tools.map((tool) => tool.name),
  }).toStrictEqual({
    system: firstRequest.system,
    actor: 'Juniper',
    copy: JSON.stringify(firstRequest),
    toolNames: expect.arrayContaining([
      'threads_read',
      'models_inspect_reply',
      'models_inspect_request',
      'instructions_render',
    ]),
  });

  expect(preview.value.tools.map((tool) => tool.name)).not.toContain('memory_recall');

  ctx.script(
    {
      toolUses: [
        { name: 'models_inspect_reply', input: { messageID: reply.messageID } },
        {
          name: 'models_inspect_request',
          input: {
            turnID: inspected.value.turnID,
            requestID: inspected.value.requestID,
          },
        },
        {
          name: 'instructions_render',
          input: {
            agentID: created.value.agentID,
            threadID,
            draft: { version: null, instructions: 'Mark the seed flats with copper labels.' },
          },
        },
      ],
    },
    { text: 'Both inspections show the earlier input.' },
  );

  const sent = await you.act('conversation.send', {
    threadID,
    membershipVersion: history.thread.membershipVersion,
    message: 'Inspect the earlier request.',
  });

  invariant(sent.kind === 'done');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const results = ctx.requests[2]?.messages.filter((message) => message.role === 'result');

  expect(results).toStrictEqual([
    expect.objectContaining({
      text: expect.stringContaining('The catalogue uses blue trays.'),
      isError: false,
    }),
    expect.objectContaining({
      text: expect.stringContaining('The catalogue uses blue trays.'),
      isError: false,
    }),
    expect.objectContaining({
      text: expect.stringContaining('Mark the seed flats with copper labels.'),
      isError: false,
    }),
  ]);

  const transcript = await you.act('agent.transcript', { threadID: member.inboxID });

  invariant(transcript.kind === 'done');

  const recorded = transcript.value.filter((entry) => entry.kind === 'tool-use-ended');

  expect({
    count: recorded.length,
    revealsText: recorded.some((entry) => /blue trays|copper labels/u.test(entry.text ?? '')),
  }).toStrictEqual({ count: 3, revealsText: false });

  const copies = await you.act('models.read-copies', { threadID: member.inboxID });

  invariant(copies.kind === 'done');

  expect(copies.value).toHaveLength(2);

  const home = await ctx.readOrdinaryThread(
    field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  );

  const [original] = home.thread.participants;

  invariant(original !== undefined);

  const joined = await ctx.actWithTap('conversation.add-agent', {
    threadID,
    agentID: field.id('agents.agent').parse(original.agentID),
  });

  const edited = await ctx.actWithTap('agents.edit', {
    agentID: created.value.agentID,
    name: 'Alder',
  });

  const removed = await ctx.actWithTap('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(member.membershipID),
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));
  invariant(edited.kind === 'done', () => JSON.stringify(edited));
  invariant(removed.kind === 'done', () => JSON.stringify(removed));

  const past = await ctx.readOrdinaryThread(threadID);
  const departedReply = await you.act('models.inspect-reply', { messageID });

  expect(past.departedParticipants?.map((participant) => participant.inboxID)).toStrictEqual([
    member.inboxID,
  ]);

  expect(
    past.messages.find((message) => message.messageID === messageID)?.replyAuthor,
  ).toStrictEqual({
    name: 'Juniper',
    model: inspected.value.requests[0]?.model ?? '',
  });

  expect(departedReply).toMatchObject({
    kind: 'done',
    value: { agent: 'Juniper', body: JSON.stringify(firstRequest), source: 'copy' },
  });
});

test.each(['copy', 'reconstructed'] as const)(
  'it delivers protected thread results from %s under the calling agent’s current rules',
  async (source) => {
    const ctx = await startGoogleTestNixie(source === 'copy');

    const you = ctx.nixie.you;
    const inspection = 'models_inspect_request';
    const replyInspection = 'models_inspect_reply';
    const render = 'instructions_render';

    const created = await ctx.actWithTap('agents.create', {
      name: 'Rowan',
      tools: ['threads_read', 'actions_list', inspection, replyInspection, render],
    });

    invariant(created.kind === 'done');

    const agentID = created.value.agentID;

    const actors = await you.act('kernel.actors', {});

    invariant(actors.kind === 'done');

    const actor = actors.value.find((one) => one.label === 'Rowan');

    invariant(actor !== undefined);

    const originalText = 'The checkered vase stands beside the window.';
    const draftText = 'Measure the vase with a linen tape.';

    ctx.script({ text: 'I have the location.' });

    const opened = await you.act('conversation.create-thread', { agentID, message: originalText });

    invariant(opened.kind === 'done');

    const threadID = field.id('conversation.thread').parse(opened.value.threadID);

    const messageID = await waitFor(async () => {
      const history = await you.act('conversation.read-thread', { threadID });

      invariant(history.kind === 'done');

      const reply = history.value.messages.at(-1);

      expect(reply?.text).toBe('I have the location.');

      invariant(reply !== undefined);

      return field.id('conversation.message').parse(reply.messageID);
    });

    const past = await you.act('models.inspect-reply', { messageID });

    const [sent] = ctx.requests;

    invariant(past.kind === 'done' && past.value.source === source && sent !== undefined);

    const body = source === 'copy' ? JSON.stringify(sent) : originalText;

    const chosen = await ctx.browser.act('agents.choose-default', { agentID });

    invariant(chosen.kind === 'done');

    const speech = ctx.startSpeech();

    await ctx.startCall();

    const [session] = speech.sessions;

    invariant(session !== undefined);

    expect(session.instructions).toContain('You are Rowan.');
    expect(session.instructions).toContain('Find other tools with tool_search');
    expect(session.tools).toIncludeAllMembers(['tool_search', 'tool_call', 'calls_goodbye']);
    expect(session.tools).not.toIncludeAnyMembers([inspection, replyInspection, render]);

    const requestInput = { turnID: past.value.turnID, requestID: past.value.requestID };

    const protectedCalls = [
      { name: inspection, input: requestInput },
      { name: replyInspection, input: { messageID } },
      {
        name: render,
        input: { agentID, threadID, draft: { version: null, instructions: draftText } },
      },
    ];

    const search = [inspection, replyInspection, render].map((name) => ({
      name: 'tool_search',
      input: { query: name },
    }));

    const use = protectedCalls.map((tool) => ({
      name: 'tool_call',
      input: { name: tool.name, input: tool.input },
    }));

    speech.script({ use: search }, { use }, { say: 'I saw both inputs and the preview.' });
    speech.hear('Open the earlier model input and preview these settings.');

    await waitFor(
      () => {
        expect(session.results).toHaveLength(search.length + use.length);
      },
      { label: 'deferred search and protected results', timeoutMs: 2000 },
    );

    expect(session.results.slice(0, search.length)).toStrictEqual(
      [inspection, replyInspection, render].map((name) => expect.stringContaining(name)),
    );

    expect(session.results.slice(search.length)).toStrictEqual([
      expect.stringContaining(body),
      expect.stringContaining(body),
      expect.stringContaining(draftText),
    ]);

    expect(session.results.slice(search.length, search.length + 2).join('\n')).toContain(
      `"source":"${source}"`,
    );

    speech.script(
      {
        use: [
          {
            name: 'tool_call',
            input: { name: 'models_read_copy', input: { requestID: past.value.requestID } },
          },
        ],
      },
      { say: 'I have no export tool.' },
    );

    speech.hear('Can you export that input?');

    await waitFor(() => {
      expect(session.results.at(-1)).toBe('You have no tool named models_read_copy.');
    });

    const longDraft = 'Keep the measurements in order. '.repeat(1100);

    speech.script(
      {
        use: [
          {
            name: 'tool_call',
            input: {
              name: render,
              input: { agentID, threadID, draft: { version: null, instructions: longDraft } },
            },
          },
        ],
      },
      { say: 'That preview is too long.' },
    );

    speech.hear('Preview this long draft.');

    await waitFor(() => {
      expect(session.results.at(-1)).toBe(
        'The result is too long for a call. Ask for a smaller result.',
      );
    });

    const activity = await you.act('kernel.activity', { newestFirst: true, limit: 100 });

    invariant(activity.kind === 'done');

    const operationNames = [
      'models.inspect-request-reference',
      'models.inspect-reply-reference',
      'instructions.render-reference',
    ];

    const actions = activity.value.records.filter((action) =>
      operationNames.includes(action.operation),
    );

    const retained = await Promise.all(
      actions.map(async (action) => {
        const result = await you.act('kernel.result', { actionID: action.id });

        return { operation: action.operation, result: JSON.stringify(result) };
      }),
    );

    expect(retained).toIncludeSameMembers(
      [...operationNames, 'instructions.render-reference'].map((operation) => ({
        operation,
        result: expect.stringContaining(actor.id),
      })),
    );

    expect(JSON.stringify(retained)).not.toMatch(
      /checkered vase|linen tape|Keep the measurements in order/u,
    );

    const denied = await ctx.actWithTap('rules.change', {
      kind: 'write',
      body: {
        name: 'Keep request bodies and prompt previews off this agent',
        agents: [await readAgentID(ctx.nixie, 'Rowan')],
        ruling: 'deny',
        effects: ['models.read-copy', 'instructions.render-reference'],
      },
    });

    invariant(denied.kind === 'done');

    speech.script({ use }, { say: 'Those requests were refused.' });
    speech.hear('Open the same inputs again.');

    await waitFor(
      () => {
        expect(session.results).toHaveLength(search.length + use.length * 2 + 2);
      },
      { label: 'refused results after the rule change', timeoutMs: 1500 },
    );

    expect(session.results.slice(-use.length)).toStrictEqual([
      expect.stringMatching(/denied|cannot open|refus/iu),
      expect.stringMatching(/denied|cannot open|refus/iu),
      expect.stringMatching(/denied|cannot open|refus/iu),
    ]);

    expect(session.results.slice(-use.length).join('\n')).not.toMatch(/checkered vase|linen tape/u);

    const stillOpen = await you.act('models.inspect-reply', { messageID });

    expect(stillOpen).toMatchObject({
      kind: 'done',
      value: { source, body: expect.stringContaining(body) },
    });

    speech.setDown(true);
    speech.setDown(false);

    const background = await waitFor(
      () => {
        const context = speech.sessions[1]?.told[0];

        invariant(context !== undefined);

        return context;
      },
      { label: 'call history after reconnect', timeoutMs: 1200 },
    );

    expect(background).toContain('snapshot');
    expect(background).not.toMatch(/checkered vase|linen tape/u);
  },
);

test('it refuses to send an oversized protected result to speech and keeps the full copy available', async () => {
  const ctx = await startGoogleTestNixie(true);

  const you = ctx.nixie.you;
  const marker = 'The copper marker identifies this survey.';
  const message = `${marker}\n${'The ridge slopes toward the meadow.\n'.repeat(1000)}`;

  ctx.script({ text: 'I have recorded the survey.' });

  const opened = await you.act('conversation.create-thread', { message });

  invariant(opened.kind === 'done');

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const messageID = await waitFor(async () => {
    const history = await ctx.readOrdinaryThread(threadID);

    const reply = history.messages.at(-1);

    invariant(reply?.text === 'I have recorded the survey.');

    return field.id('conversation.message').parse(reply.messageID);
  });

  const [sent] = ctx.requests;

  invariant(sent !== undefined);

  const body = JSON.stringify(sent);

  invariant(body.includes(marker) && body.length > 32_000);

  const speech = ctx.startSpeech();

  await ctx.startCall();

  const [session] = speech.sessions;

  invariant(session !== undefined);

  speech.script({
    use: [{ name: 'tool_call', input: { name: 'models_inspect_reply', input: { messageID } } }],
  });

  speech.hear('Open the input for the survey reply.');

  await waitFor(() => {
    expect(session.results).toHaveLength(1);
  });

  const inspected = await you.act('models.inspect-reply', { messageID });
  const activity = await you.act('kernel.activity', { newestFirst: true, limit: 30 });

  invariant(activity.kind === 'done');

  const reference = activity.value.records.find(
    (action) => action.operation === 'models.inspect-reply-reference',
  );

  invariant(reference !== undefined);

  const retained = await you.act('kernel.result', { actionID: reference.id });

  expect({ speech: session.results, inspected }).toStrictEqual({
    speech: ['The result is too long for a call. Ask for a smaller result.'],
    inspected: expect.objectContaining({
      kind: 'done',
      value: expect.objectContaining({ source: 'copy', body }),
    }),
  });

  expect(JSON.stringify(retained)).not.toInclude(marker);
});

test('it opens the originating request behind a cross-thread post after restarting', async () => {
  const ctx = await startGoogleTestNixie(true);

  const you = ctx.nixie.you;
  const destinationID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  const rule = await ctx.actWithTap('rules.change', {
    kind: 'write',
    body: { name: 'Allow delivery notes', ruling: 'allow', effects: ['conversation.post-thread'] },
  });

  invariant(rule.kind === 'done', () => JSON.stringify(rule));

  const toolName = 'threads_send';

  const hasSendResult = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'result' && message.name === toolName);

  ctx.script(
    {
      toolUses: [
        {
          name: toolName,
          input: {
            threadID: destinationID,
            message: 'The courier left the parcel beside the steps.',
          },
        },
      ],
    },
    { text: 'I sent the parcel note.', when: hasSendResult },
    { text: 'I have the parcel note.', when: (request) => !hasSendResult(request) },
  );

  const source = await you.act('conversation.create-thread', {
    message: 'Post the parcel location.',
  });

  invariant(source.kind === 'done');

  await waitFor(() => {
    const toolResult = ctx.requests
      .find(hasSendResult)
      ?.messages.find((message) => message.role === 'result' && message.name === toolName);

    expect(toolResult).toMatchObject({ isError: false });
  });

  const posted = await waitFor(async () => {
    const result = await you.act('conversation.read-thread', { threadID: destinationID });

    invariant(result.kind === 'done');

    const message = result.value.messages.find(
      (entry) => entry.text === 'The courier left the parcel beside the steps.',
    );

    invariant(message !== undefined);

    return message;
  });

  const [request] = ctx.requests;

  invariant(request !== undefined);

  await ctx.restart();

  const messageID = field.id('conversation.message').parse(posted.messageID);

  const inspected = await ctx.nixie.you.act('models.inspect-reply', { messageID });

  invariant(inspected.kind === 'done');

  expect(inspected.value.body).toBe(JSON.stringify(request));
});

test('it names Google in the health of nixie', async () => {
  const ctx = await startGoogleTestNixie();
  const health = await ctx.readHealth();

  expect(health).toContain('google');
});

test('it refuses a connected account outside the creation capability’s recorded limits', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  const creator = await ctx.actWithTap('agents.create', {
    name: 'Alder',
    tools: ['agents_create'],
    accounts: [],
  });

  invariant(creator.kind === 'done', () => JSON.stringify(creator));

  ctx.script(
    {
      toolUses: [
        { name: 'agents_create', input: { name: 'Cedar', accounts: [connected.accountID] } },
      ],
    },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
  );

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    agentID: creator.value.agentID,
    message: 'Make a helper that reads my account.',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  expect(JSON.stringify(ctx.requests[1]?.messages)).toContain(
    `You can't give these accounts: ${connected.accountID}.`,
  );
});

test.each([
  { places: ['address desk@bindery.example'], rulings: [], outcome: 'done' },
  { places: ['address desk@bindery.example'], rulings: ['allow'], outcome: 'done' },
  { places: [], rulings: [], outcome: 'asked' },
  { places: [], rulings: ['allow'], outcome: 'done' },
  { places: [], rulings: ['allow', 'ask'], outcome: 'asked' },
  { places: [], rulings: ['allow', 'deny'], outcome: 'denied' },
  { places: ['address desk@bindery.example'], rulings: ['deny'], outcome: 'denied' },
] as const)('it applies $outcome with mail rules $rulings and places $places', async (row) => {
  const ctx = await startGoogleTestNixie();

  await ctx.connect();

  const known = await ctx.markKnown('desk@bindery.example');

  invariant(known.kind === 'done');

  const created = await ctx.actWithTap('agents.create', {
    name: 'Maple',
    tools: ['gmail_send'],
    accounts: ['wren@example.org'],
    places: [...row.places],
  });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  const actors = await ctx.nixie.you.act('kernel.actors', {});

  invariant(actors.kind === 'done');

  const actor = actors.value.find((entry) => entry.label === 'Maple');

  invariant(actor);

  for (const ruling of row.rulings) {
    const rule = await ctx.actWithTap('rules.change', {
      kind: 'write',
      body: {
        name: `${ruling} bindery mail`,
        ruling,
        agents: [await readAgentID(ctx.nixie, 'Maple')],
        effects: ['google.mail-send'],
      },
    });

    invariant(rule.kind === 'done', () => JSON.stringify(rule));
  }

  const sent = await ctx.nixie.host
    .capability(actor, ['google.mail-send'])
    .act('google.mail-send', {
      to: ['desk@bindery.example'],
      subject: 'Book cover',
      text: 'Please leave the cover untrimmed.',
    });

  expect(sent).toMatchObject({ kind: row.outcome });
});

test.each([
  { places: ['address desk@bindery.example'], ruling: 'allow', sent: 1, questions: 0 },
  { places: [], ruling: null, sent: 0, questions: 1 },
  { places: [], ruling: 'allow', sent: 1, questions: 0 },
  { places: ['address desk@bindery.example'], ruling: 'deny', sent: 0, questions: 0 },
] as const)(
  'it applies the mail rule $ruling with places $places in an ordinary thread',
  async (row) => {
    const ctx = await startGoogleTestNixie();

    await ctx.connect();

    const known = await ctx.markKnown('desk@bindery.example');

    invariant(known.kind === 'done');

    const created = await ctx.actWithTap('agents.create', {
      name: 'Maple',
      tools: ['gmail_send'],
      accounts: ['wren@example.org'],
      places: [...row.places],
    });

    invariant(created.kind === 'done', () => JSON.stringify(created));

    const actors = await ctx.nixie.you.act('kernel.actors', {});

    invariant(actors.kind === 'done');

    const actor = actors.value.find((entry) => entry.label === 'Maple');

    invariant(actor);

    if (row.ruling !== null) {
      const rule = await ctx.actWithTap('rules.change', {
        kind: 'write',
        body: {
          name: 'Bindery mail',
          ruling: row.ruling,
          agents: [await readAgentID(ctx.nixie, 'Maple')],
          effects: ['google.mail-send'],
        },
      });

      invariant(rule.kind === 'done', () => JSON.stringify(rule));
    }

    ctx.script(
      {
        toolUses: [
          {
            name: 'gmail_send',
            input: {
              to: ['desk@bindery.example'],
              subject: 'Book cover',
              text: 'Please leave the cover untrimmed.',
            },
          },
        ],
      },
      { text: 'I checked on the letter.' },
    );

    const opened = await ctx.nixie.you.act('conversation.create-thread', {
      agentID: created.value.agentID,
      message: 'Send the bindery our cover measurements.',
    });

    invariant(opened.kind === 'done', () => JSON.stringify(opened));

    const mailResult = await waitFor(() => {
      const result = ctx.requests[1]?.messages.findLast(
        (message) => message.role === 'result' && message.name === 'gmail_send',
      );

      invariant(result?.role === 'result');

      return result;
    });

    if (row.ruling === 'deny') {
      expect(mailResult).toMatchObject({
        isError: true,
        text: "Wren's rule `Bindery mail` refuses this call, so it did not run.",
      });
    }

    const questions = await ctx.nixie.you.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done');

    expect({
      sent: ctx.google.gmail.open('wren@example.org').listSent().length,
      questions: questions.value.length,
    }).toStrictEqual({ sent: row.sent, questions: row.questions });
  },
);

test('it applies an edited starter rule outside the agent’s places with its original note', async () => {
  const ctx = await startGoogleTestNixie();

  await ctx.connect();

  const created = await ctx.actWithTap('agents.create', {
    name: 'Aster',
    tools: ['gmail_send'],
    accounts: ['wren@example.org'],
    places: [],
  });

  invariant(created.kind === 'done');

  const actors = await ctx.nixie.you.act('kernel.actors', {});

  invariant(actors.kind === 'done');

  const actor = actors.value.find((entry) => entry.label === 'Aster');

  invariant(actor);

  const listed = await ctx.nixie.you.act('rules.list', {});

  invariant(listed.kind === 'done');

  const starter = listed.value.find(
    (rule) =>
      rule.body?.name === 'allow-sends-to-known' &&
      rule.body.effects?.includes('google.mail-send') === true,
  );

  invariant(starter?.body?.note !== undefined);

  const edited = await ctx.actWithTap('rules.change', {
    kind: 'edit',
    rule: starter.rule,
    base: starter.version,
    body: {
      ...starter.body,
      agents: [await readAgentID(ctx.nixie, 'Aster')],
      effects: ['google.mail-send'],
      impact: { destinations: [{ kind: 'address', in: ['studio@ceramics.example'] }] },
    },
  });

  invariant(edited.kind === 'done');

  const sent = await ctx.nixie.host
    .capability(actor, ['google.mail-send'])
    .act('google.mail-send', {
      to: ['studio@ceramics.example'],
      subject: 'Kiln shelf',
      text: 'Please leave the blue bowls on the top shelf.',
    });

  expect(sent).toMatchObject({ kind: 'done' });
});

test('it applies an accepted Always allow offer outside the agent’s places on the next calendar read', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  const created = await ctx.actWithTap('agents.create', {
    name: 'Linden',
    tools: ['calendar_list_events'],
    accounts: ['wren@example.org'],
    places: [],
  });

  invariant(created.kind === 'done');

  const actors = await ctx.nixie.you.act('kernel.actors', {});

  invariant(actors.kind === 'done');

  const actor = actors.value.find((entry) => entry.label === 'Linden');

  invariant(actor);

  const calendar = ctx.nixie.host.capability(actor, ['google.calendar-list-events']);

  const input = {
    accountID: connected.accountID,
    from: '2027-03-02T00:00:00Z',
    to: '2027-03-03T00:00:00Z',
  };

  const asked = await calendar.act('google.calendar-list-events', input);

  invariant(asked.kind === 'asked');
  invariant(asked.reason?.text === "it reaches outside the agent's places");

  const offer = z.object({ always: ruleInputSchema }).parse(asked.reason.detail).always;

  const questions = await ctx.browser.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done');

  const question = questions.value.find((entry) => entry.id === asked.questionID);

  invariant(question?.description.kind === 'drawn');

  const approved = await ctx.browser.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  invariant(approved.kind === 'done' && approved.value.kind === 'answered');

  const saved = await ctx.actWithTap('rules.change', { kind: 'write', body: offer });

  invariant(saved.kind === 'done');

  const later = await calendar.act('google.calendar-list-events', input);

  expect(later).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'google.account', id: connected.accountID }],
    value: { accountID: connected.accountID, events: [], next: null },
  });
});

test('it shows the connected account address on a clone approval', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  const source = await ctx.actWithTap('agents.create', {
    name: 'Sorrel',
    accounts: [connected.accountID],
  });

  invariant(source.kind === 'done');

  const asked = await ctx.nixie.host
    .capability(ctx.nixie.actors.assistant, ['agents.clone'])
    .act('agents.clone', { agentID: source.value.agentID, name: 'Chicory' });

  invariant(asked.kind === 'asked');

  const questions = await ctx.browser.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done');

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn');

  expect(question.description.value.fields).toContainEqual({
    label: 'Accounts',
    value: 'wren@example.org',
  });
});

test.each([
  { accounts: ['wren@example.org'], response: 'Prune the pears' },
  { accounts: [], response: 'No Google account is connected that this work may use' },
])('it uses the cloned agent’s account setting on a call with $accounts', async (row) => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  ctx.google.calendar.seed('wren@example.org', {
    id: 'fruit',
    summary: 'Prune the pears',
    organizer: 'robin@library.example',
    start: '2027-03-02T09:00:00Z',
    end: '2027-03-02T10:00:00Z',
  });

  const created = await ctx.actWithTap('agents.create', {
    name: 'Alder',
    tools: ['calendar_list_events'],
    accounts: [...row.accounts],
  });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  const cloned = await ctx.actWithTap('agents.clone', {
    name: 'Hazel',
    agentID: created.value.agentID,
  });

  invariant(cloned.kind === 'done', () => JSON.stringify(cloned));

  const chosen = await ctx.browser.act('agents.choose-default', { agentID: cloned.value.agentID });

  invariant(chosen.kind === 'done');

  const speech = ctx.startSpeech();

  speech.script(
    { use: [{ name: 'tool_search', input: { query: 'calendar_list_events' } }] },
    {
      use: [
        {
          name: 'tool_call',
          input: {
            name: 'calendar_list_events',
            input: {
              accountID: connected.accountID,
              from: '2027-03-02T00:00:00Z',
              to: '2027-03-03T00:00:00Z',
            },
          },
        },
      ],
    },
    { say: 'I checked the calendar.' },
  );

  await ctx.startCall();

  speech.hear('What is on tomorrow?');

  await waitFor(() => {
    const [search, result] = speech.sessions[0]?.results ?? [];

    expect(search).toContain('calendar_list_events');
    expect(result).toContain(row.response);
    expect(result?.includes('Prune the pears')).toBe(row.accounts.length > 0);
  });
});

test('it wakes no agent without the mail account when a thread trigger fires', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  const agent = await ctx.actWithTap('agents.create', {
    name: 'Cedar',
    tools: ['gmail_read'],
    accounts: [],
  });

  invariant(agent.kind === 'done', () => JSON.stringify(agent));

  const threadID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  const added = await ctx.actWithTap('conversation.add-agent', {
    threadID,
    agentID: field.id('agents.agent').parse(agent.value.agentID),
  });

  invariant(added.kind === 'done', () => JSON.stringify(added));

  const set = await ctx.browser.act('threads.wait', {
    threadID,
    when: { on: 'google.mail-arrived', match: { accountID: connected.accountID } },
  });

  // The reply says nothing, so no agent is woken by another's words.
  ctx.script({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

  await ctx.google.waitForAnswers();

  ctx.google.gmail
    .open('wren@example.org')
    .deliver({ from: 'seeds@orchard.example', subject: 'Your marrows' });

  ctx.advance(3 * 60_000);

  await waitFor(async () => {
    const turns = await ctx.nixie.you.act('agent.turns', {
      threadID: CONVERSATION_THREAD_ID,
      sinceMs: 0,
    });

    invariant(turns.kind === 'done', () => JSON.stringify(turns));

    expect(turns.value.map((turn) => turn.outcome)).toStrictEqual(['finished']);
  });

  expect({
    set: set.kind,
    wakes: ctx.requests.map((request) => request.system.includes('You are Cedar.')),
  }).toStrictEqual({ set: 'done', wakes: [false] });
});

test('it refuses a thread trigger for a mail account that no agent there may use', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  const agent = await ctx.actWithTap('agents.create', {
    name: 'Cedar',
    tools: ['gmail_read', 'triggers_set'],
    accounts: [],
  });

  invariant(agent.kind === 'done', () => JSON.stringify(agent));

  const agentID = field.id('agents.agent').parse(agent.value.agentID);

  ctx.script({ text: 'Noted.' });

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    agentID,
    message: 'Keep this thread for the marrows.',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const set = await ctx.browser.act('threads.wait', {
    threadID,
    when: { on: 'google.mail-arrived', match: { accountID: connected.accountID } },
  });

  expect(set).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['threadID'], message: expect.stringContaining('google.mail-read') }],
  });
});

test('it shows that a thread trigger cannot fire once no agent there may use its mail account', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  const agent = await ctx.actWithTap('agents.create', {
    name: 'Cedar',
    tools: ['gmail_read', 'triggers_set'],
    accounts: [connected.accountID],
  });

  invariant(agent.kind === 'done', () => JSON.stringify(agent));

  const agentID = field.id('agents.agent').parse(agent.value.agentID);

  ctx.script({ text: 'Noted.' });

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    agentID,
    message: 'Keep this thread for the marrows.',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const set = await ctx.browser.act('threads.wait', {
    threadID,
    when: { on: 'google.mail-arrived', match: { accountID: connected.accountID } },
  });

  const before = await ctx.browser.act('threads.list-waits', {});
  const edited = await ctx.actWithTap('agents.edit', { agentID, accounts: [] });
  const after = await ctx.browser.act('threads.list-waits', {});

  expect({
    set: set.kind,
    edited: edited.kind,
    before: before.kind === 'done' ? before.value.map((one) => one.canFire) : before,
    after: after.kind === 'done' ? after.value.map((one) => one.canFire) : after,
  }).toStrictEqual({ set: 'done', edited: 'done', before: [true], after: [false] });
});

test('it lists no missed mail to a setter of a thread trigger that may not use the account', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  await ctx.google.waitForAnswers();

  ctx.google.gmail
    .open('wren@example.org')
    .deliver({ from: 'seeds@orchard.example', subject: 'Your marrows' });

  const agent = await ctx.actWithTap('agents.create', {
    name: 'Cedar',
    tools: ['gmail_read', 'triggers_set'],
    accounts: [],
  });

  invariant(agent.kind === 'done', () => JSON.stringify(agent));

  const threadID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  const added = await ctx.actWithTap('conversation.add-agent', {
    threadID,
    agentID: field.id('agents.agent').parse(agent.value.agentID),
  });

  invariant(added.kind === 'done', () => JSON.stringify(added));

  const silent = { toolUses: [{ name: 'turn_end_silently', input: {} }] };

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: {
            when: { on: 'google.mail-arrived', match: { accountID: connected.accountID } },
          },
        },
      ],
      when: (request) => request.system.includes('You are Cedar.'),
    },
    { ...silent, when: (request) => request.system.includes('You are Cedar.') },
    { ...silent, when: (request) => !request.system.includes('You are Cedar.') },
  );

  await ctx.postToThread(threadID, 'Watch for the marrows.');

  await waitFor(() => {
    expect(
      ctx.requests.filter((request) => request.system.includes('You are Cedar.')),
    ).toHaveLength(2);
  });

  const [, second] = ctx.requests.filter((request) => request.system.includes('You are Cedar.'));
  const result = JSON.stringify(second?.messages);

  expect({
    isSet: result.includes('isNew'),
    holdsMail: result.includes('Your marrows'),
  }).toStrictEqual({ isSet: true, holdsMail: false });
});

test('it uses the participating agent’s accounts and skills in an ordinary thread', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  ctx.google.calendar.seed('wren@example.org', {
    id: 'workshop',
    summary: 'Refinish the workbench',
    start: '2027-03-02T09:00:00Z',
    end: '2027-03-02T10:00:00Z',
  });

  const skill = await ctx.nixie.you.act('skills.write', {
    name: 'wood-finishing',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: wood-finishing\ndescription: Finishing instructions.\n---\nWax the edges first.\n',
      },
    ],
  });

  invariant(skill.kind === 'done', () => JSON.stringify(skill));

  const agent = await ctx.actWithTap('agents.create', {
    name: 'Cedar',
    tools: ['calendar_list_events', 'skills_read'],
    accounts: [],
    skills: [],
  });

  invariant(agent.kind === 'done', () => JSON.stringify(agent));

  ctx.script(
    {
      toolUses: [
        {
          name: 'calendar_list_events',
          input: {
            accountID: connected.accountID,
            from: '2027-03-02T00:00:00Z',
            to: '2027-03-03T00:00:00Z',
          },
        },
        { name: 'skills_read', input: { name: 'wood-finishing' } },
      ],
    },
    { text: 'I checked what I can use.' },
  );

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    agentID: agent.value.agentID,
    message: 'Check tomorrow’s workshop plans and the finishing instructions.',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  const results = await waitFor(() => {
    const [, request] = ctx.requests;

    invariant(request !== undefined);

    return request.messages.filter((message) => message.role === 'result');
  });

  expect(results.map((result) => ({ name: result.name, text: result.text }))).toStrictEqual([
    {
      name: 'calendar_list_events',
      text: expect.stringContaining('No Google account is connected that this work may use'),
    },
    { name: 'skills_read', text: expect.stringContaining('not-listed') },
  ]);
});

test('it wakes the conversation on matching mail and keeps delivered words after you forget the account', async () => {
  const ctx = await startGoogleTestNixie();
  const connected = await ctx.connect();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: {
            when: {
              on: 'google.mail-arrived',
              match: { accountID: connected.accountID, from: ['seeds@orchard.example'] },
            },
          },
        },
      ],
    },
    { text: 'I will watch for it.' },
    { text: 'They wrote.' },
    { text: 'It is dry.' },
  );

  await ctx.post('Tell me when the seed shop writes.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
    expect(ctx.google.requests.some((request) => request.address.endsWith('/profile'))).toBeTrue();
  });

  await ctx.google.waitForAnswers();

  ctx.google.gmail
    .open('wren@example.org')
    .deliver({ from: 'seeds@orchard.example', subject: 'Your marrows' });

  ctx.advance(3 * 60_000);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const woken = JSON.stringify(ctx.requests[2]?.messages);

  expect(woken).toInclude('Your marrows');

  const forgotten = await ctx.browser.act('google.forget-account', {
    accountID: connected.accountID,
  });

  await ctx.post('How is the soil?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  const after = JSON.stringify(ctx.requests[3]);

  expect(forgotten.kind).toBe('done');
  expect(after).toInclude('Your marrows');
  expect(after).toInclude('orchard.example');
});
