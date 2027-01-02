import { expect, onTestFinished, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { schemas } from '../../ordinary/schemas.ts';
import { LETTER_WAIT_MS } from '../../test-utils/build-yard.ts';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

async function setupTest(options?: Parameters<typeof startTalkHost>[0]) {
  const host = await startTalkHost(options);

  const controller = new AbortController();

  onTestFinished(() => {
    controller.abort();
  });

  return {
    ...host,

    // Follows the live feed up to the stop. At each answer, and at the stop, it reads which action gave
    // each answer, as a page does.
    followStop: async () => {
      const events: { kind: string; answeredFrom: unknown[] }[] = [];

      for await (const event of host.you().follow(0, controller.signal)) {
        if (!['kernel.question-answered', 'conversation.stopped'].includes(event.kind)) {
          continue;
        }

        const read = await host.you().act('kernel.questions', { state: 'answered' });

        invariant(read.kind === 'done', 'the answered questions are read');

        events.push({
          kind: event.kind,
          answeredFrom: read.value.map(
            (question) => question.state.kind === 'answered' && question.state.answeredFrom,
          ),
        });

        if (event.kind === 'conversation.stopped') {
          break;
        }
      }

      return events;
    },
  };
}

test('it stops an ordinary turn independently of a queued send and a waiting approval', async () => {
  const ctx = await setupTest({
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'shed-agent',
      readAgentID: () => Promise.resolve('shed-agent'),
      readAgentName: () => Promise.resolve('Forest'),
      resolveAgent: () => Promise.resolve({ agentID: 'shed-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
    },
  });

  const first = ctx.askInConversation('Sam');

  await ctx.jobs.get('Sam').begun.promise;

  const second = ctx.askInConversation('Ana');

  await ctx.settle();

  const open = await ctx.readOpen();

  const queued = open
    .flatMap((record) => record.sends)
    .find((send) => send.outcome === 'pending' && send.state === 'queued');

  invariant(queued !== undefined, 'the second letter is queued');

  ctx.asking.add('yard.mail');

  const asked = await ctx.askInConversation('Drew');

  invariant(asked.kind === 'asked', 'the third letter waits for approval');

  const draft = ctx.scriptHeld({ text: 'I have the gate map.' });

  await ctx.post('Where is the gate?');

  await draft.entered;

  const held = await ctx.you().act('kernel.pause', {
    only: { type: 'threads.thread', id: CONVERSATION_THREAD_ID },
  });

  invariant(held.kind === 'done');

  const stopped = await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    sendIDs: [],
  });

  await ctx.settle();

  const turns = await ctx.readTurns();
  const openAfterStop = await ctx.readOpen();

  const queuedAfterStop = openAfterStop
    .flatMap((record) => record.sends)
    .find((send) => send.sendID === queued.sendID);

  const cancelled = await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    sendIDs: [queued.sendID],
  });

  invariant(cancelled.kind === 'done');

  ctx.jobs.get('Sam').finish.resolve();

  await first;

  await ctx.pressResume();

  await second;

  await ctx.settle();

  const cards = await ctx.readQuestions();

  expect({
    stop: stopped.kind === 'done' ? stopped.value : stopped.kind,
    turns,
    queued: queuedAfterStop?.state,
    cancelled: cancelled.value,
    posted: ctx.jobs.posted,
    openCards: cards.map((question) => question.id),
  }).toStrictEqual({
    stop: { stopped: [] },
    turns: [{ outcome: 'interrupted', tools: [] }],
    queued: 'queued',
    cancelled: { stopped: [queued.sendID] },
    posted: ['Sam'],
    openCards: [asked.questionID],
  });
});

test('it calls off a queued letter that another agent of the conversation asked for', async () => {
  const ctx = await setupTest({
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'shed-agent',
      readAgentID: () => Promise.resolve('shed-agent'),
      readAgentName: () => Promise.resolve('Forest'),
      resolveAgent: (_wired, choice) =>
        Promise.resolve({ agentID: choice.agentID ?? 'shed-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
    },
  });

  const threadID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  await ctx.you().act('conversation.add-agent', { threadID, agentID: 'orchard-agent' });

  const read = await ctx.you().act('conversation.read-thread', { threadID });

  const second = pickDoneValue(read).thread.participants.find(
    (participant) => participant.agentID === 'orchard-agent',
  );

  invariant(second !== undefined, 'the second agent takes part');

  const first = ctx.askInConversation('Sam');

  await ctx.jobs.get('Sam').begun.promise;

  const queued = ctx.askInConversation('Ana', second.inboxID);

  await ctx.settle();

  const open = await ctx.you().act('kernel.activity', {
    about: { type: 'threads.thread', id: second.inboxID },
    state: 'open',
  });

  const sendIDs = pickDoneValue(open).records.flatMap((record) =>
    record.sends.map((send) => send.sendID),
  );

  await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    sendIDs,
  });

  ctx.jobs.get('Sam').finish.resolve();
  ctx.jobs.get('Ana').finish.resolve();

  await Promise.all([first, queued]);
  await ctx.settle();

  expect({ sends: sendIDs.length, posted: ctx.jobs.posted }).toStrictEqual({
    sends: 1,
    posted: ['Sam'],
  });
});

test('it calls off the letter that is queued, and lets the one that has begun finish', async () => {
  const ctx = await setupTest();

  ctx.script({
    toolUses: [
      { name: 'yard_mail', input: { to: 'Sam' } },
      { name: 'yard_mail', input: { to: 'Ana' } },
    ],
  });

  const cut = ctx.scriptHeld({ text: 'Both are on their way.' });

  await ctx.post('Mail the seed list to Sam and Ana.');
  await ctx.jobs.get('Sam').begun.promise;

  // Each call in turn stops waiting for its letter, so the assistant writes again.
  ctx.advanceClock(LETTER_WAIT_MS);

  await ctx.settle();

  ctx.advanceClock(LETTER_WAIT_MS);

  await cut.entered;

  const stopped = await ctx.pressStop();

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const requestsWhileStopped = ctx.requests.length;

  ctx.script({ text: 'Only the letter to Sam went.' });

  await ctx.pressResume();
  await ctx.settle();

  const turns = await ctx.readTurns();

  expect({
    stopped: stopped.length,
    posted: ctx.jobs.posted,
    requestsWhileStopped,
    outcomes: turns.map((turn) => turn.outcome),
    texts: await ctx.readTexts(),
    open: await ctx.readOpen(),
  }).toStrictEqual({
    stopped: 1,
    posted: ['Sam'],
    requestsWhileStopped: 2,
    outcomes: ['interrupted', 'finished'],
    texts: ['Mail the seed list to Sam and Ana.', 'Only the letter to Sam went.'],
    open: [],
  });
});

test('it calls off a letter whose call still waits for it', async () => {
  const ctx = await setupTest();

  // One letter in the lane keeps the next one queued.
  ctx.script(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
    { toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] },
    { text: 'Only the letter to Sam went.' },
  );

  await ctx.post('Mail the seed list to Sam, then to Ana.');
  await ctx.jobs.get('Sam').begun.promise;

  ctx.advanceClock(LETTER_WAIT_MS);

  await ctx.settle();
  await ctx.pressStop();

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();
  await ctx.pressResume();
  await ctx.settle();

  expect({ posted: ctx.jobs.posted, open: await ctx.readOpen() }).toStrictEqual({
    posted: ['Sam'],
    open: [],
  });
});

test.each(['restart', 'crash'] as const)(
  'it keeps a stopped letter from going through a %s and your Resume, and tells the assistant in neutral words',
  async (end) => {
    const ctx = await setupTest();

    // The letter to Sam keeps the lane, so the one to Ana stays queued.
    ctx.script({
      toolUses: [
        { name: 'yard_mail', input: { to: 'Sam' } },
        { name: 'yard_mail', input: { to: 'Ana' } },
      ],
    });

    await ctx.post('Mail the seed list to Sam and Ana.');
    await ctx.jobs.get('Sam').begun.promise;

    ctx.advanceClock(LETTER_WAIT_MS);

    await ctx.settle();

    const stopped = await ctx.pressStop();

    await ctx[end]();

    ctx.jobs.get('Sam').finish.resolve();

    await ctx.settle();

    ctx.script({ text: 'The letter to Ana did not go.' }, { text: 'That is all.' });

    await ctx.pressResume();
    await ctx.settle();

    // A letter that the crash cut off is tried again after a while.
    ctx.advanceClock(60_000);

    await ctx.settle();

    expect({
      stopped: stopped.length,
      hasPostedAna: ctx.jobs.posted.includes('Ana'),
      open: await ctx.readOpen(),
    }).toStrictEqual({ stopped: 1, hasPostedAna: false, open: [] });

    expect(JSON.stringify(ctx.requests.at(-1)?.messages)).toContain(
      'nixie held this call back before it went. A rule refused it, or Robin stopped the conversation.',
    );
  },
);

test('it starts no turn for a message until you press Resume, then answers it', async () => {
  const ctx = await setupTest();

  await ctx.pressStop();

  ctx.script({ text: 'Saturday it is.' });

  await ctx.post('When do the beans go in?');
  await ctx.settle();

  const requestsWhileStopped = ctx.requests.length;

  await ctx.pressResume();
  await ctx.settle();

  expect({ requestsWhileStopped, texts: await ctx.readTexts() }).toStrictEqual({
    requestsWhileStopped: 0,
    texts: ['When do the beans go in?', 'Saturday it is.'],
  });
});

test('it ends a turn that waits to try the model again, and promises no other try', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'the queue is long' } });

  await ctx.post('When do the beans go in?');
  await ctx.settle();

  const updatesBefore = [...ctx.updates];

  await ctx.pressStop();
  await ctx.settle();

  // Long past the time of the next try.
  ctx.advanceClock(600_000);

  await ctx.settle();

  expect({
    updatesBefore,
    updatesAfter: ctx.updates.slice(updatesBefore.length),
    turns: await ctx.readTurns(),
    requests: ctx.requests.length,
  }).toStrictEqual({
    updatesBefore: ['turn-started', 'retry-wait'],
    updatesAfter: ['retry-wait-ended', 'turn-ended'],
    turns: [{ outcome: 'interrupted', tools: [] }],
    requests: 1,
  });
});

test('it answers a message sent after a Stop that ended a wait for the model once you press Resume', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'the queue is long' } });

  await ctx.post('When do the beans go in?');
  await ctx.settle();
  await ctx.pressStop();
  await ctx.settle();
  await ctx.post('Make that the peas.');
  await ctx.settle();

  const requestsWhileStopped = ctx.requests.length;

  ctx.script({ text: 'Saturday it is.' });

  await ctx.pressResume();
  await ctx.settle();

  expect({
    requestsWhileStopped,
    texts: await ctx.readTexts(),
    turns: await ctx.readTurns(),
  }).toStrictEqual({
    requestsWhileStopped: 1,
    texts: ['When do the beans go in?', 'Make that the peas.', 'Saturday it is.'],
    turns: [
      { outcome: 'interrupted', tools: [] },
      { outcome: 'finished', tools: [] },
    ],
  });
});

test('it starts no turn on the Resume after such a Stop, and answers the message you send next', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'the queue is long' } });

  await ctx.post('When do the beans go in?');
  await ctx.settle();
  await ctx.pressStop();
  await ctx.settle();
  await ctx.pressResume();
  await ctx.settle();

  const requestsAfterResume = ctx.requests.length;

  ctx.script({ text: 'Saturday it is.' });

  await ctx.post('Make that the peas.');
  await ctx.settle();

  expect({ requestsAfterResume, texts: await ctx.readTexts() }).toStrictEqual({
    requestsAfterResume: 1,
    texts: ['When do the beans go in?', 'Make that the peas.', 'Saturday it is.'],
  });
});

test('it goes on with a turn that waits to try the model again after a pause that nobody interrupted', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'the queue is long' } },
    { text: 'Saturday it is.' },
  );

  await ctx.post('When do the beans go in?');
  await ctx.settle();

  await ctx
    .you()
    .act('kernel.pause', { only: { type: 'threads.thread', id: CONVERSATION_THREAD_ID } });

  ctx.advanceClock(600_000);

  await ctx.settle();

  const whilePaused = await ctx.readTurns();

  await ctx.pressResume();
  await ctx.settle();

  expect({
    whilePaused,
    texts: await ctx.readTexts(),
    turns: await ctx.readTurns(),
  }).toStrictEqual({
    whilePaused: [{ outcome: null, tools: [] }],
    texts: ['When do the beans go in?', 'Saturday it is.'],
    turns: [{ outcome: 'finished', tools: [] }],
  });
});

test('it calls off a queued letter that comes after five hundred others in one press', async () => {
  const ctx = await setupTest();

  // The letter to Sam keeps the lane, so the one to Ana stays queued.
  ctx.script({
    toolUses: [
      { name: 'yard_mail', input: { to: 'Sam' } },
      { name: 'yard_mail', input: { to: 'Ana' } },
    ],
  });

  await ctx.post('Mail the seed list to Sam and Ana.');
  await ctx.jobs.get('Sam').begun.promise;

  ctx.advanceClock(LETTER_WAIT_MS);

  await ctx.settle();

  const records = await ctx.readOpen();

  const queued = records
    .flatMap((record) => record.sends)
    .find((send) => send.outcome === 'pending' && send.state === 'queued');

  invariant(queued !== undefined, 'the letter to Ana is queued');

  const sendIDs = [
    ...Array.from({ length: 500 }, (_, index) => `other-${String(index)}`),
    queued.sendID,
  ];

  const stopped = await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    sendIDs,
  });

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  expect({ stopped, posted: ctx.jobs.posted, open: await ctx.readOpen() }).toMatchObject({
    stopped: { kind: 'done', value: { stopped: sendIDs } },
    posted: ['Sam'],
    open: [],
  });
});

test('it leaves a letter that has begun alone when a press names it', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] }, { text: 'Sent.' });

  await ctx.post('Mail the seed list to Sam.');
  await ctx.jobs.get('Sam').begun.promise;

  const [record] = await ctx.readOpen();

  const [send] = record?.sends ?? [];

  invariant(record !== undefined && send !== undefined, 'the letter is under way');

  await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    sendIDs: [send.sendID],
  });

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const after = await ctx.you().act('kernel.activity', { actionID: record.id });

  expect(after).toMatchObject({
    kind: 'done',
    value: { records: [{ sends: [{ outcome: 'done' }] }] },
  });
});

test('it keeps the approval of a thread that the conversation started', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');

  await ctx.askFromStartedThread();

  await ctx
    .you()
    .act('kernel.pause', { only: { type: 'threads.thread', id: CONVERSATION_THREAD_ID } });

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn', 'the started thread asked for approval');

  const approved = await ctx.you().act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  invariant(approved.kind === 'done' && approved.value.kind === 'held', 'the approval waits');

  await ctx.pressStop();

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.pressResume();
  await ctx.settle();

  expect(ctx.jobs.posted).toStrictEqual(['Sam']);
});

test('it cancels an approval given between the last read and Stop, even across a restart', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');
  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] });

  const cut = ctx.scriptHeld({ text: 'I asked you.' });

  await ctx.post('Mail the seed list to Ana.');

  await cut.entered;

  const only = { type: 'threads.thread', id: CONVERSATION_THREAD_ID };

  await ctx.you().act('kernel.pause', { only });

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn', 'the card is still unanswered');

  const approved = await ctx.you().act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  invariant(approved.kind === 'done' && approved.value.kind === 'held', 'the approval waits');

  const stopped = await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    sendIDs: [],
  });

  await ctx.settle();
  await ctx.restart();

  ctx.jobs.get('Ana').finish.resolve();
  ctx.script({ text: 'No mail sent.' });

  await ctx.pressResume();
  await ctx.settle();

  const result = await ctx.you().act('kernel.result', { actionID: card.actionID });
  const answered = await ctx.you().act('kernel.questions', { state: 'answered' });

  invariant(stopped.kind === 'done' && answered.kind === 'done', 'the stop and the read are done');

  expect({
    result: result.kind === 'done' && result.value.result?.kind,
    answeredFrom: answered.value.map(
      (question) => question.state.kind === 'answered' && question.state.answeredFrom,
    ),
    posted: ctx.jobs.posted,
    open: await ctx.readQuestions(),
  }).toStrictEqual({
    result: 'rejected',
    answeredFrom: [{ type: 'kernel.action', id: stopped.actionID }],
    posted: [],
    open: [],
  });
});

test('it shows every approval it cancelled from its first live event, and a late answer adds none', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');

  ctx.script({
    toolUses: [
      { name: 'yard_mail', input: { to: 'Sam' } },
      { name: 'yard_mail', input: { to: 'Ana' } },
    ],
  });

  const cut = ctx.scriptHeld({ text: 'I asked you.' });

  await ctx.post('Mail the seed list to Sam and Ana.');

  await cut.entered;

  await ctx
    .you()
    .act('kernel.pause', { only: { type: 'threads.thread', id: CONVERSATION_THREAD_ID } });

  const cards = await ctx.readQuestions();

  const approve = () =>
    Promise.all(
      cards.map((card) =>
        ctx.you().act('kernel.answer', {
          questionID: card.id,
          choice: 'approve',
          seenDescriptionVersion:
            card.description.kind === 'drawn' ? card.description.version : null,
        }),
      ),
    );

  await approve();

  const feed = ctx.followStop();

  // The feed has caught up, and waits for the next event.
  await ctx.settle();

  const stopped = await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse(CONVERSATION_THREAD_ID),
    sendIDs: [],
  });

  ctx.advanceClock(1000);

  const events = await feed;
  const late = await approve();
  const log = await ctx.readOpenedLog();

  invariant(stopped.kind === 'done', 'the stop is done');

  const from = { type: 'kernel.action', id: stopped.actionID };

  expect({
    events,
    late: late.map((answer) => answer.kind === 'done' && answer.value.kind),
    logged: log
      .map((event) => event.envelope.kind)
      .filter((kind) => ['kernel.question-answered', 'conversation.stopped'].includes(kind)),
  }).toStrictEqual({
    events: [
      { kind: 'kernel.question-answered', answeredFrom: [from, from] },
      { kind: 'kernel.question-answered', answeredFrom: [from, from] },
      { kind: 'conversation.stopped', answeredFrom: [from, from] },
    ],
    late: ['closed', 'closed'],
    logged: ['kernel.question-answered', 'kernel.question-answered', 'conversation.stopped'],
  });
});

test('it leaves a card that waits for you open, and starts what you approve after Resume', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');
  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] });

  const cut = ctx.scriptHeld({ text: 'I asked you.' });

  await ctx.post('Mail the seed list to Ana.');

  await cut.entered;

  await ctx.pressStop();
  await ctx.settle();

  const [question] = await ctx.readQuestions();

  invariant(question?.description.kind === 'drawn', 'the card is open');

  await ctx.you().act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await ctx.settle();

  const postedWhileStopped = [...ctx.jobs.posted];

  ctx.script({ text: 'Sent.' });

  await ctx.pressResume();
  await ctx.jobs.get('Ana').begun.promise;

  ctx.jobs.get('Ana').finish.resolve();

  await ctx.settle();

  expect({ postedWhileStopped, posted: ctx.jobs.posted }).toStrictEqual({
    postedWhileStopped: [],
    posted: ['Ana'],
  });
});

test('it ends the turn alone when you interrupt it, and the queued letter goes', async () => {
  const ctx = await setupTest();

  ctx.script({
    toolUses: [
      { name: 'yard_mail', input: { to: 'Sam' } },
      { name: 'yard_mail', input: { to: 'Ana' } },
    ],
  });

  const cut = ctx.scriptHeld({ text: 'Both are on their way.' });

  await ctx.post('Mail the seed list to Sam and Ana.');
  await ctx.jobs.get('Sam').begun.promise;

  ctx.advanceClock(LETTER_WAIT_MS);

  await ctx.settle();

  ctx.advanceClock(LETTER_WAIT_MS);

  await cut.entered;

  ctx.script({ text: 'Both went.' }, { text: 'Both went.' });

  await ctx.pressInterrupt();

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.jobs.get('Ana').begun.promise;

  ctx.jobs.get('Ana').finish.resolve();

  await ctx.settle();

  const turns = await ctx.readTurns();

  expect({ posted: ctx.jobs.posted, first: turns[0]?.outcome }).toStrictEqual({
    posted: ['Sam', 'Ana'],
    first: 'interrupted',
  });
});

test('it never sends a letter that you cancel in a thread of its own', async () => {
  const ctx = await setupTest({
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'shed-agent',
      readAgentID: () => Promise.resolve('shed-agent'),
      readAgentName: () => Promise.resolve('Forest'),
      resolveAgent: () => Promise.resolve({ agentID: 'shed-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
      slots: 4,
    },
  });

  ctx.script({ text: 'Noted.' });

  const opened = await ctx.you().act('conversation.create-thread', {
    message: 'The gutter drips.',
    agentID: 'shed-agent',
  });

  const threadID = schemas.threadIDInput.parse(pickDoneValue(opened).threadID);

  const read = await ctx.you().act('conversation.read-thread', { threadID });

  const [participant] = pickDoneValue(read).thread.participants;

  invariant(participant !== undefined, 'the thread has its agent');

  await waitFor(async () => {
    const turns = await ctx.readTurns(participant.inboxID);

    expect(turns).toMatchObject([{ outcome: 'finished' }]);
  });

  const first = ctx.askInConversation('Sam');

  await ctx.jobs.get('Sam').begun.promise;

  const queued = ctx.askInConversation('Ana', participant.inboxID);

  const readSendIDs = async () => {
    const open = await ctx.you().act('kernel.activity', {
      about: { type: 'threads.thread', id: participant.inboxID },
      state: 'open',
    });

    return pickDoneValue(open).records.flatMap((record) => record.sends.map((send) => send.sendID));
  };

  const sendIDs = await waitFor(async () => {
    const found = await readSendIDs();

    expect(found).toHaveLength(1);

    return found;
  });

  await ctx.you().act('conversation.stop', { threadID, sendIDs });

  ctx.jobs.get('Sam').finish.resolve();
  ctx.jobs.get('Ana').finish.resolve();

  await Promise.all([first, queued]);

  // Both letters have ended once neither action is open, so one that went would be posted by now.
  await waitFor(async () => {
    const open = await ctx.you().act('kernel.activity', { state: 'open' });

    expect(pickDoneValue(open).records).toStrictEqual([]);
  });

  expect({ sends: sendIDs.length, posted: ctx.jobs.posted }).toStrictEqual({
    sends: 1,
    posted: ['Sam'],
  });
});

test('it holds the turns of a paused thread alone until you resume it', async () => {
  const ctx = await setupTest({
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'shed-agent',
      readAgentID: () => Promise.resolve('shed-agent'),
      readAgentName: () => Promise.resolve('Forest'),
      resolveAgent: () => Promise.resolve({ agentID: 'shed-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
      slots: 4,
    },
  });

  ctx.script({ text: 'Noted.' });

  const opened = await ctx.you().act('conversation.create-thread', {
    message: 'The gutter drips.',
    agentID: 'shed-agent',
  });

  const threadID = schemas.threadIDInput.parse(pickDoneValue(opened).threadID);
  const only = { type: 'conversation.thread', id: threadID };

  const read = await ctx.you().act('conversation.read-thread', { threadID });

  const [participant] = pickDoneValue(read).thread.participants;

  invariant(participant !== undefined, 'the thread has its agent');

  await waitFor(async () => {
    const turns = await ctx.readTurns(participant.inboxID);

    expect(turns).toMatchObject([{ outcome: 'finished' }]);
  });

  await ctx.you().act('kernel.pause', { only });

  ctx.script({ text: 'The gate is by the shed.' }, { text: 'It is the joint.' });

  await ctx.you().act('conversation.post-thread', { threadID, message: 'Which part drips?' });
  await ctx.post('Where is the gate?');

  // The conversation's turn came after the paused thread's post, so that post has had its chance.
  await waitFor(async () => {
    const turns = await ctx.readTurns();

    expect(turns).toMatchObject([{ outcome: 'finished' }]);
  });

  const requestsWhilePaused = ctx.requests.length;

  await ctx.you().act('kernel.resume', { only });

  await waitFor(async () => {
    const turns = await ctx.readTurns(participant.inboxID);

    expect(turns).toMatchObject([{ outcome: 'finished' }, { outcome: 'finished' }]);
  });

  expect({
    requestsWhilePaused,
    requests: ctx.requests.length,
    original: await ctx.readTexts(),
  }).toStrictEqual({
    requestsWhilePaused: 2,
    requests: 3,
    original: ['Where is the gate?', 'The gate is by the shed.'],
  });
});

test('it interrupts the agents of the named thread alone', async () => {
  const ctx = await setupTest({
    ordinary: {
      isUser: (id) => id === 'owner',
      initialAgentID: 'shed-agent',
      readAgentID: () => Promise.resolve('shed-agent'),
      readAgentName: () => Promise.resolve('Forest'),
      resolveAgent: () => Promise.resolve({ agentID: 'shed-agent' }),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
      slots: 4,
    },
  });

  const other = ctx.scriptHeld({ text: 'The drip is from the joint.' });

  const opened = await ctx.you().act('conversation.create-thread', {
    message: 'The gutter drips.',
    agentID: 'shed-agent',
  });

  const threadID = schemas.threadIDInput.parse(pickDoneValue(opened).threadID);

  await other.entered;

  const original = ctx.scriptHeld({ text: 'The gate is by the shed.' });

  await ctx.post('Where is the gate?');

  await original.entered;

  await ctx.you().act('kernel.pause', { only: { type: 'conversation.thread', id: threadID } });

  const stopped = await ctx.you().act('conversation.stop', { threadID, sendIDs: [] });

  original.release();

  const read = await ctx.you().act('conversation.read-thread', { threadID });

  const [participant] = pickDoneValue(read).thread.participants;

  invariant(participant !== undefined, 'the thread has its agent');

  await waitFor(async () => {
    const turns = await ctx.readTurns(participant.inboxID);

    expect(turns).toMatchObject([{ outcome: 'interrupted' }]);
  });

  await waitFor(async () => {
    const turns = await ctx.readTurns();

    expect(turns).toMatchObject([{ outcome: 'finished' }]);
  });

  expect(stopped.kind).toBe('done');
});

test('it refuses to stop a thread that nixie has none of', async () => {
  const ctx = await setupTest();

  const result = await ctx.you().act('conversation.stop', {
    threadID: schemas.threadIDInput.parse('cth_none'),
    sendIDs: [],
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-thread' } });
});
