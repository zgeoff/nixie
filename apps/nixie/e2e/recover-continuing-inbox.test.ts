import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startGoogleTestNixie } from '../src/google/test-utils/start-google-test-nixie.ts';

test('it keeps an ordinary inbox through a thread reminder, approval restart, and silent cross-thread send', async () => {
  const ctx = await startGoogleTestNixie(true);
  const connected = await ctx.connect();

  const publicThreadID = field.id('conversation.thread');

  const readThread = async (id: ReturnType<typeof publicThreadID.parse>) => {
    const read = await ctx.nixie.you.act('conversation.read-thread', { threadID: id });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    return read.value;
  };

  const readCards = async () => {
    const read = await ctx.nixie.you.act('kernel.questions', { state: 'open' });

    invariant(read.kind === 'done', 'the approval cards could be read');

    return read.value;
  };

  ctx.google.calendar.seed('wren@example.org', {
    id: 'harbor-morning',
    summary: 'Harbor shuttle, morning',
    start: '2027-03-01T10:00:00Z',
    end: '2027-03-01T10:30:00Z',
  });

  ctx.google.calendar.seed('wren@example.org', {
    id: 'harbor-evening',
    summary: 'Harbor shuttle, evening',
    start: '2027-03-01T17:00:00Z',
    end: '2027-03-01T17:45:00Z',
  });

  ctx.google.calendar.seed('wren@example.org', {
    id: 'harbor-next',
    summary: 'Harbor shuttle, extra sailing',
    start: '2027-03-02T11:00:00Z',
    end: '2027-03-02T11:25:00Z',
  });

  const reminder = 'Compare the harbor shuttle times again.';
  const opening = 'Compare today’s harbor shuttle times and remind me daily.';
  const comparison = 'The morning shuttle is fifteen minutes faster.';
  const mail = 'A gangway is closed';

  const countReads = (day: string) =>
    ctx.google.requests.filter(
      (request) =>
        request.address.endsWith('/events') &&
        request.query.get('timeMin')?.startsWith(day) === true,
    ).length;

  const firstRead = Promise.withResolvers<void>();

  ctx.script({
    gate: firstRead.promise,
    toolUses: [
      {
        name: 'calendar_list_events',
        input: { from: '2027-03-01T09:00:00Z', to: '2027-03-02T00:00:00Z' },
      },
    ],
  });

  const openedSource = await ctx.nixie.you.act('conversation.create-thread', { message: opening });

  invariant(openedSource.kind === 'done', () => JSON.stringify(openedSource));

  const threadID = publicThreadID.parse(openedSource.value.threadID);

  const sourceHistory = await readThread(threadID);

  const [source] = sourceHistory.thread.participants;

  invariant(source, 'the new thread has an agent');

  ctx.script(
    {
      toolUses: [
        {
          name: 'reminders_set',
          input: {
            name: 'Shuttle times',
            note: reminder,
            threadID,
            when: { schedule: { repeat: { frequency: 'daily', at: ['09:15'] }, zone: 'UTC' } },
          },
        },
        {
          name: 'triggers_set',
          input: {
            when: {
              on: 'google.mail-arrived',
              match: {
                accountID: connected.accountID,
                from: ['dock@harbor.example'],
              },
            },
          },
        },
      ],
    },
    { text: comparison },
  );

  firstRead.resolve();

  const post = async (message: string) => {
    const sent = await ctx.nixie.you.act('conversation.send', {
      threadID,
      message,
      membershipVersion: sourceHistory.thread.membershipVersion,
    });

    invariant(sent.kind === 'done', () => JSON.stringify(sent));
  };

  const readHistory = async () => {
    const read = await readThread(threadID);

    return read.messages.flatMap((message) => (message.text === null ? [] : [message.text]));
  };

  const waitForReply = (text: string, requestCount: number) =>
    waitFor(async () => {
      expect(ctx.requests).toHaveLength(requestCount);

      const history = await readHistory();

      expect(history.at(-1)).toBe(text);

      return history;
    });

  const afterComparison = await waitForReply(comparison, 3);

  expect(JSON.stringify(ctx.requests[1]?.messages.at(-1))).toInclude('Harbor shuttle, evening');

  const setReminders = await ctx.nixie.you.act('reminders.list', {});

  invariant(setReminders.kind === 'done', 'the reminder could be read before it came due');

  const [setReminder] = setReminders.value.reminders;

  invariant(setReminder, 'the agent set the reminder');

  expect(setReminders.value.reminders).toStrictEqual([
    {
      reminderID: setReminder.reminderID,
      name: 'Shuttle times',
      note: reminder,
      state: 'scheduled',
      timing: 'every day at 09:15 (always UTC)',
      threadID,
      nextAtMs: Date.parse('2027-03-01T09:15:00Z'),
      cameAtMs: [],
    },
  ]);

  expect({
    history: afterComparison,
    requests: ctx.requests.length,
    reads: countReads('2027-03-01'),
  }).toStrictEqual({ history: [opening, comparison], requests: 3, reads: 1 });

  const allowPost = await ctx.actWithTap('rules.change', {
    kind: 'write',
    body: {
      name: 'Allow posting to the harbor board',
      ruling: 'allow',
      effects: ['conversation.post-thread'],
    },
  });

  invariant(allowPost.kind === 'done', 'the fixture allows the agent to post');

  const ask = await ctx.nixie.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'Review the next calendar read',
      ruling: 'ask',
      effects: ['google.calendar-list-events'],
    },
  });

  expect(ask.kind).toBe('done');

  const draft = Promise.withResolvers<void>();
  const draftText = 'Bring a light jacket.';
  const packing = 'What should I pack for the harbor?';

  ctx.script(
    { text: draftText, gate: draft.promise },
    {
      toolUses: [
        {
          name: 'calendar_list_events',
          input: { from: '2027-03-02T00:00:00Z', to: '2027-03-03T00:00:00Z' },
        },
      ],
    },
    { text: 'I asked to read tomorrow’s shuttle times.' },
  );

  ctx.advance(14 * 60_000);

  await post(packing);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  ctx.advance(60_000);

  const arrived = await waitFor(async () => {
    const read = await readThread(threadID);

    const notes = read.messages.filter((message) => message.text?.includes(reminder) === true);

    expect(notes).toHaveLength(1);

    return notes[0];
  });

  expect(arrived).toMatchObject({
    author: { kind: 'reminder', reminderID: setReminder.reminderID },
    recipientMembershipIDs: [source.membershipID],
    text: expect.stringContaining('09:15'),
  });

  expect(arrived?.atMs).toBeWithin(
    Date.parse('2027-03-01T09:15:00Z'),
    Date.parse('2027-03-01T09:16:00Z'),
  );

  const duringDraft = await readHistory();

  expect(ctx.requests).toHaveLength(4);
  expect(duringDraft).not.toInclude(draftText);

  await ctx.google.waitForAnswers();

  ctx.google.gmail.open('wren@example.org').deliver({ from: 'dock@harbor.example', subject: mail });
  ctx.advance(3 * 60_000);

  await waitFor(async () => {
    const history = await readHistory();

    expect(history.join('\n')).toInclude(mail);
  });

  expect(ctx.requests).toHaveLength(4);

  draft.resolve();

  const afterAsk = await waitForReply('I asked to read tomorrow’s shuttle times.', 6);

  expect(ctx.requests).toHaveLength(6);

  const woken = JSON.stringify(ctx.requests[4]?.messages);

  expect(woken).toInclude(draftText);
  expect(woken).toInclude(reminder);
  expect(woken).toInclude(mail);
  expect(woken.indexOf(reminder)).toBeLessThan(woken.indexOf(mail));
  expect(JSON.stringify(ctx.requests[5]?.messages.at(-1))).toInclude('Waiting for');

  const [card] = await readCards();

  invariant(card?.description.kind === 'drawn', 'the waiting calendar read has a card');

  const unrelated = 'What time is it?';
  const answer = 'It is 09:18.';

  ctx.script({ toolUses: [{ name: 'time_now', input: {} }] }, { text: answer });

  await post(unrelated);

  const afterUnrelated = await waitForReply(answer, 8);
  const stillWaiting = await readCards();

  expect({
    cards: stillWaiting.map((item) => item.id),
    reads: countReads('2027-03-02'),
    requests: ctx.requests.length,
  }).toStrictEqual({ cards: [card.id], reads: 0, requests: 8 });

  const beforeRestart = await ctx.nixie.you.act('agent.transcript', { threadID: source.inboxID });

  invariant(beforeRestart.kind === 'done', 'the saved transcript could be read');

  expect(beforeRestart.value.filter((item) => item.kind === 'request-started')).toHaveLength(8);

  await ctx.restart();

  const afterRestart = await readCards();

  expect(afterRestart.map((item) => ({ id: item.id, actionID: item.actionID }))).toStrictEqual([
    { id: card.id, actionID: card.actionID },
  ]);

  expect(ctx.requests).toHaveLength(8);

  const approvedReply = 'Tomorrow’s extra shuttle leaves at eleven.';

  ctx.script({ text: approvedReply });

  const approved = await ctx.nixie.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  expect(approved.kind).toBe('done');

  const afterApproval = await waitForReply(approvedReply, 9);

  expect({
    requests: ctx.requests.length,
    reads: countReads('2027-03-02'),
    cards: await readCards(),
  }).toStrictEqual({ requests: 9, reads: 1, cards: [] });

  expect(JSON.stringify(ctx.requests[8]?.messages)).toInclude('Harbor shuttle, extra sailing');

  const boardOpening = 'Keep the harbor board here.';
  const send = 'Put the eleven o’clock sailing on the harbor board.';
  const posted = 'Extra shuttle tomorrow at eleven.';

  const readTurns = async (inboxID: string) => {
    const read = await ctx.nixie.you.act('agent.turns', { threadID: inboxID, sinceMs: 0 });

    invariant(read.kind === 'done', 'the turn history could be read');

    return read.value.map((turn) => ({ outcome: turn.outcome, hasReply: turn.replyID !== null }));
  };

  const silentTurn = { outcome: 'finished', hasReply: false } as const;
  const endsSilently = { toolUses: [{ name: 'turn_end_silently', input: {} }] };

  ctx.script(endsSilently);

  const openedBoard = await ctx.nixie.you.act('conversation.create-thread', {
    message: boardOpening,
    agentID: source.agentID,
  });

  invariant(openedBoard.kind === 'done', () => JSON.stringify(openedBoard));

  const boardID = publicThreadID.parse(openedBoard.value.threadID);

  const newBoard = await readThread(boardID);

  const [board] = newBoard.thread.participants;

  invariant(board, 'the board has an inbox for its agent');

  expect(board.inboxID).not.toBe(source.inboxID);
  expect(board.agentID).toBe(source.agentID);

  await waitFor(async () => {
    const boardTurns = await readTurns(board.inboxID);

    expect(boardTurns).toStrictEqual([silentTurn]);
  });

  const readsBoard = (request: ModelRequest) =>
    JSON.stringify(request.messages).includes(boardOpening);

  ctx.script(
    { toolUses: [{ name: 'threads_send', input: { threadID: boardID, message: posted } }] },
    { ...endsSilently, when: readsBoard },
    { ...endsSilently, when: (request) => !readsBoard(request) },
  );

  await post(send);

  await waitFor(() => {
    const receipt = ctx.requests
      .findLast((request) => !readsBoard(request))
      ?.messages.findLast(
        (message) => message.role === 'result' && message.name === 'threads_send',
      );

    invariant(receipt?.role === 'result', 'the source read the send receipt');

    expect(receipt.isError).toBeFalse();
    expect(receipt.text).toContain('"wakes":true');
  });

  await waitFor(async () => {
    const sourceTurns = await readTurns(source.inboxID);
    const boardTurns = await readTurns(board.inboxID);

    expect(sourceTurns.at(-1)).toStrictEqual(silentTurn);
    expect(boardTurns).toStrictEqual([silentTurn, silentTurn]);
  });

  const boardAfterSend = await readThread(boardID);

  expect(boardAfterSend.messages.map((message) => message.text)).toStrictEqual([
    boardOpening,
    posted,
  ]);

  expect(boardAfterSend.messages[1]).toMatchObject({
    author: { kind: 'agent', agentID: source.agentID },
    originThreadID: threadID,
    recipientMembershipIDs: [board.membershipID],
  });

  expect(ctx.requests).toHaveLength(13);

  const followUp = 'Which shuttle was faster when we first checked?';
  const followUpReply = 'The morning shuttle was fifteen minutes faster.';

  ctx.script({ text: followUpReply });

  await post(followUp);
  await waitForReply(followUpReply, 14);

  await ctx.restart();

  const history = await readHistory();

  const readRequestIDs = async (id: string, entries: typeof beforeRestart.value) => {
    const you = ctx.nixie.you;

    const copies = await you.act('models.read-copies', { threadID: id });

    invariant(copies.kind === 'done', 'the saved copies could be listed');

    const requestIDs = entries
      .filter((item) => item.kind === 'request-started')
      .map((item) => {
        const requestID = item.detail['requestID'];

        invariant(typeof requestID === 'string', 'the transcript names the request');

        return requestID;
      });

    expect(copies.value.map((copy) => copy.requestID).toSorted()).toStrictEqual(
      requestIDs.toSorted(),
    );

    return requestIDs;
  };

  const readSavedBody = async (requestID: string) => {
    const nixie = ctx.nixie;

    const opened = await nixie.you.act('models.read-copy', { requestID });

    invariant(opened.kind === 'done', `request ${requestID} could be opened`);

    const copy = await nixie.downloads['request-copies']?.readOpened(requestID);

    invariant(copy?.kind === 'read', `request ${requestID} could be downloaded`);

    return new TextDecoder().decode(copy.bytes);
  };

  const you = ctx.nixie.you;

  const [transcript, boardTranscript, reminders, result, listed, restoredSource, currentBoard] =
    await Promise.all([
      you.act('agent.transcript', { threadID: source.inboxID }),
      you.act('agent.transcript', { threadID: board.inboxID }),
      you.act('reminders.list', {}),
      you.act('kernel.result', { actionID: card.actionID }),
      you.act('conversation.list', {}),
      readThread(threadID),
      readThread(boardID),
    ]);

  invariant(transcript.kind === 'done', 'the saved transcript survived restart');
  invariant(boardTranscript.kind === 'done', 'the board transcript could be read');
  invariant(reminders.kind === 'done', 'the recurring reminder could be read');
  invariant(result.kind === 'done', 'the original calendar action could be read');

  const head = await ctx.nixie.host.readHeadSeq();

  invariant(listed.kind === 'done', 'the thread list survived restart');

  expect(listed.value.next).toBeNull();

  expect(listed.value.items.map((thread) => thread.threadID).toSorted()).toStrictEqual(
    [CONVERSATION_THREAD_ID, threadID, boardID].toSorted(),
  );

  expect(restoredSource.thread.participants).toStrictEqual([source]);
  expect(currentBoard.thread.participants).toStrictEqual([board]);
  expect(currentBoard.messages).toStrictEqual(boardAfterSend.messages);

  const silent: string[] = [];
  const peerWakes: unknown[] = [];

  for await (const event of ctx.nixie.you.follow(0, new AbortController().signal)) {
    if (event.kind === 'agent.turn-ended' && event.clear['silent'] === true) {
      silent.push(event.subject.id);
    }

    if (
      event.kind === 'threads.delivered' &&
      event.clear['wakes'] === true &&
      event.clear['wakeChain'] === 'peer'
    ) {
      peerWakes.push(event.clear['threadID']);
    }

    if (event.seq >= head) {
      break;
    }
  }

  const sourceRequests = ctx.requests.filter((request) => !readsBoard(request));
  const boardRequests = ctx.requests.filter(readsBoard);

  const savedInputs = transcript.value
    .filter((item) => item.kind === 'input')
    .map((item) => item.text)
    .join('\n');

  const [sourceRequestIDs, boardRequestIDs] = await Promise.all([
    readRequestIDs(source.inboxID, transcript.value),
    readRequestIDs(board.inboxID, boardTranscript.value),
  ]);

  const [sourceBodies, boardBodies] = await Promise.all([
    Promise.all(sourceRequestIDs.map((id) => readSavedBody(id))),
    Promise.all(boardRequestIDs.map((id) => readSavedBody(id))),
  ]);

  expect({ source: sourceBodies, board: boardBodies }).toStrictEqual({
    source: sourceRequests.map((request) => JSON.stringify(request)),
    board: boardRequests.map((request) => JSON.stringify(request)),
  });

  const pickVisibleWords = (text: string) =>
    [reminder, mail].find((words) => text.includes(words)) ?? text;

  const collectVisibleText = (body: string, texts: readonly string[] = history) => {
    const request: unknown = JSON.parse(body);

    invariant(isRecord(request) && Array.isArray(request['messages']), 'the copy has messages');

    const messages: readonly unknown[] = request['messages'];

    const words = messages.flatMap((message) => {
      if (isRecord(message) && message['role'] === 'user') {
        return typeof message['text'] === 'string' ? [message['text']] : [];
      }

      if (
        !isRecord(message) ||
        message['role'] !== 'assistant' ||
        !Array.isArray(message['content'])
      ) {
        return [];
      }

      const content: readonly unknown[] = message['content'];

      return content.flatMap((block) =>
        isRecord(block) && block['type'] === 'text' && typeof block['text'] === 'string'
          ? [block['text']]
          : [],
      );
    });

    const visibleWords = texts.map((text) => pickVisibleWords(text));

    return words.flatMap((line) =>
      visibleWords
        .filter((text) => line.includes(text))
        .toSorted((left, right) => line.indexOf(left) - line.indexOf(right)),
    );
  };

  const beforeDraft = [...afterComparison, packing];

  const orderForModel = (texts: readonly string[]) => [
    ...beforeDraft,
    draftText,
    ...texts.slice(beforeDraft.length).filter((text) => text !== draftText),
  ];

  expect({
    source: sourceBodies.map((body) => collectVisibleText(body)),
    board: boardBodies.map((body) => collectVisibleText(body, [...history, boardOpening, posted])),
  }).toStrictEqual({
    source: [
      afterComparison.slice(0, -1),
      afterComparison.slice(0, -1),
      afterComparison.slice(0, -1),
      beforeDraft,
      orderForModel(afterAsk.slice(0, -1)),
      orderForModel(afterAsk.slice(0, -1)),
      orderForModel(afterUnrelated.slice(0, -1)),
      orderForModel(afterUnrelated.slice(0, -1)),
      orderForModel(afterApproval.slice(0, -1)),
      orderForModel(history.slice(0, -2)),
      orderForModel(history.slice(0, -2)),
      orderForModel(history.slice(0, -1)),
    ].map((texts) => texts.map((text) => pickVisibleWords(text))),
    board: [[boardOpening], [boardOpening, posted]],
  });

  expect({
    history: history.filter((text) => !text.includes(reminder) && !text.includes(mail)),
    reminderNotes: history.filter((text) => text.includes(reminder)).length,
    savedInputs: [
      opening,
      packing,
      reminder,
      mail,
      unrelated,
      'Harbor shuttle, extra sailing',
      send,
      followUp,
    ].filter((text) => savedInputs.includes(text)),
    savedRequests: transcript.value.filter((item) => item.kind === 'request-started').length,
    sourceRequests: sourceRequests.length,
    boardRequests: boardRequests.length,
    reads: countReads('2027-03-02'),
    approvedInput: result.value.input,
    nextNotes: reminders.value.reminders.map((item) => item.nextAtMs),
    silent: silent.toSorted(),
    peerWakes,
    toolSets: new Set(ctx.requests.map((request) => JSON.stringify(request.tools))).size,
  }).toStrictEqual({
    history: [
      opening,
      comparison,
      packing,
      draftText,
      'I asked to read tomorrow’s shuttle times.',
      unrelated,
      answer,
      approvedReply,
      send,
      followUp,
      followUpReply,
    ],
    reminderNotes: 1,
    savedInputs: [
      opening,
      packing,
      reminder,
      mail,
      unrelated,
      'Harbor shuttle, extra sailing',
      send,
      followUp,
    ],
    savedRequests: 12,
    sourceRequests: 12,
    boardRequests: 2,
    reads: 1,
    approvedInput: {
      kind: 'present',
      value: { from: '2027-03-02T00:00:00Z', to: '2027-03-03T00:00:00Z' },
    },
    nextNotes: [Date.parse('2027-03-02T09:15:00Z')],
    silent: [source.inboxID, board.inboxID, board.inboxID].toSorted(),
    peerWakes: [board.inboxID],
    toolSets: 1,
  });
});
