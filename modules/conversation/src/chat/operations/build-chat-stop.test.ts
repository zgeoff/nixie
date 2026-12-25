import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { LETTER_WAIT_MS } from '../../test-utils/build-yard.ts';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

function setupTest() {
  return startTalkHost();
}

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

  await ctx.pressRestart();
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
  await ctx.pressRestart();
  await ctx.settle();

  expect({ posted: ctx.jobs.posted, open: await ctx.readOpen() }).toStrictEqual({
    posted: ['Sam'],
    open: [],
  });
});

test.each(['restart', 'crash'] as const)(
  'it keeps a stopped letter from going through a %s and your Restart, and tells the assistant in neutral words',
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

    await ctx.pressRestart();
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

test('it starts no turn for a message until you press Restart, then answers it', async () => {
  const ctx = await setupTest();

  await ctx.pressStop();

  ctx.script({ text: 'Saturday it is.' });

  await ctx.post('When do the beans go in?');
  await ctx.settle();

  const requestsWhileStopped = ctx.requests.length;

  await ctx.pressRestart();
  await ctx.settle();

  expect({ requestsWhileStopped, texts: await ctx.readTexts() }).toStrictEqual({
    requestsWhileStopped: 0,
    texts: ['When do the beans go in?', 'Saturday it is.'],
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

  await ctx.you().act('conversation.stop', { sendIDs: [send.sendID] });

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const after = await ctx.you().act('kernel.activity', { actionID: record.id });

  expect(after).toMatchObject({
    kind: 'done',
    value: { records: [{ sends: [{ outcome: 'done' }] }] },
  });
});

test('it leaves a card that waits for you open, and starts what you approve after Restart', async () => {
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

  await ctx.pressRestart();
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
