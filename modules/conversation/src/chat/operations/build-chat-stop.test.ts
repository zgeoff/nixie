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

  await ctx.settle();

  const requestsAfterStop = ctx.requests.length;

  ctx.script({ text: 'Only the letter to Sam went.' });
  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const words = JSON.stringify(ctx.requests.at(-1)?.messages);

  const turns = await ctx.readTurns();

  expect({
    stopped: stopped.length,
    posted: ctx.jobs.posted,
    requestsAfterStop,
    outcomes: turns.map((turn) => turn.outcome),
    texts: await ctx.readTexts(),
    late: ctx.late.length,
    isTold: words.includes('Mail the seed list to Ana'),
    open: await ctx.readOpen(),
  }).toStrictEqual({
    stopped: 1,
    posted: ['Sam'],
    requestsAfterStop: 2,
    outcomes: ['interrupted', 'finished'],
    texts: ['Mail the seed list to Sam and Ana.', 'Only the letter to Sam went.'],
    late: 1,
    isTold: true,
    open: [],
  });
});

test('it calls off a letter whose call still waits for it', async () => {
  const ctx = await setupTest();

  // One letter in the lane keeps the next one queued.
  ctx.script(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
    { toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] },
  );

  await ctx.post('Mail the seed list to Sam, then to Ana.');
  await ctx.jobs.get('Sam').begun.promise;

  ctx.advanceClock(LETTER_WAIT_MS);

  await ctx.settle();
  await ctx.pressStop();

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  expect({ posted: ctx.jobs.posted, open: await ctx.readOpen() }).toStrictEqual({
    posted: ['Sam'],
    open: [],
  });
});

test('it calls off a letter that a pause holds, through a restart and the resume', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] }, { text: 'It waits.' });

  await ctx.you().act('kernel.pause', {});
  await ctx.post('Mail the seed list to Ana.');
  await ctx.settle();

  const stopped = await ctx.pressStop();

  await ctx.restart();
  await ctx.you().act('kernel.resume', {});
  await ctx.settle();

  expect({
    stopped: stopped.length,
    posted: ctx.jobs.posted,
    open: await ctx.readOpen(),
  }).toStrictEqual({ stopped: 1, posted: [], open: [] });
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
    sends: [{ actionID: record.id, sendID: send.sendID, sentence: 'Mail the seed list to Sam' }],
  });

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const after = await ctx.you().act('kernel.activity', { actionID: record.id });

  expect(after).toMatchObject({
    kind: 'done',
    value: { records: [{ sends: [{ outcome: 'done' }] }] },
  });
});

test('it lets the same letter go when you ask again', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] }, { text: 'It waits.' });

  await ctx.you().act('kernel.pause', {});
  await ctx.post('Mail the seed list to Ana.');
  await ctx.settle();
  await ctx.pressStop();
  await ctx.you().act('kernel.resume', {});
  await ctx.settle();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] }, { text: 'Sent.' });

  await ctx.post('Send it after all.');
  await ctx.jobs.get('Ana').begun.promise;

  ctx.jobs.get('Ana').finish.resolve();

  await ctx.settle();

  expect(ctx.jobs.posted).toStrictEqual(['Ana']);
});

test('it tells the assistant what it called off at its next turn, and nothing twice', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] }, { text: 'It waits.' });

  await ctx.you().act('kernel.pause', {});
  await ctx.post('Mail the seed list to Ana.');
  await ctx.settle();
  await ctx.pressStop();
  await ctx.you().act('kernel.resume', {});
  await ctx.settle();

  const before = ctx.requests.length;

  ctx.script({ text: 'Understood.' });

  await ctx.post('Thanks.');
  await ctx.settle();

  const words = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    before,
    late: ctx.late.length,
    stops: words.split('stopped the turn').length - 1,
    names: words.includes('Mail the seed list to Ana'),
  }).toStrictEqual({ before: 2, late: 0, stops: 1, names: true });
});

test('it says nothing when no turn ran and nothing was queued', async () => {
  const ctx = await setupTest();

  await ctx.pressStop();

  const texts = await ctx.readTexts();

  expect(texts).toStrictEqual([]);
});

test('it leaves a card that waits for you open', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');
  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] });

  const cut = ctx.scriptHeld({ text: 'I asked you.' });

  await ctx.post('Mail the seed list to Ana.');

  await cut.entered;

  await ctx.pressStop();
  await ctx.settle();

  const [question] = await ctx.readQuestions();

  expect(question?.operation).toBe('yard.mail');
});

test('it keeps a stop that a crash follows at once', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] }, { text: 'It waits.' });

  await ctx.you().act('kernel.pause', {});
  await ctx.post('Mail the seed list to Ana.');
  await ctx.settle();
  await ctx.pressStop();
  await ctx.crash();
  await ctx.you().act('kernel.resume', {});
  await ctx.settle();

  expect({ posted: ctx.jobs.posted, open: await ctx.readOpen() }).toStrictEqual({
    posted: [],
    open: [],
  });
});

test('it calls off a letter that a press names with the longest sentence it takes', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] }, { text: 'It waits.' });

  await ctx.you().act('kernel.pause', {});
  await ctx.post('Mail the seed list to Ana.');
  await ctx.settle();

  const [record] = await ctx.readOpen();

  const [send] = record?.sends ?? [];

  invariant(record !== undefined && send !== undefined, 'the letter is queued');

  const stopped = await ctx.you().act('conversation.stop', {
    sends: [{ actionID: record.id, sendID: send.sendID, sentence: `${'🌱'.repeat(499)}a\u{FFFD}` }],
  });

  await ctx.you().act('kernel.resume', {});
  await ctx.settle();

  expect({ kind: stopped.kind, posted: ctx.jobs.posted }).toStrictEqual({
    kind: 'done',
    posted: [],
  });
});

test('it drops the line that named a called-off letter you forget, and the letter never goes', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] }, { text: 'It waits.' });

  await ctx.you().act('kernel.pause', {});
  await ctx.post('Write to Ana.');
  await ctx.settle();
  await ctx.pressStop();

  const [actionID] = await ctx.readCalls();

  invariant(actionID !== undefined, 'the letter began an action');

  await ctx.you().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });
  await ctx.you().act('kernel.resume', {});
  await ctx.settle();

  ctx.script({ text: 'Fine.' });

  await ctx.post('Thanks.');
  await ctx.settle();

  const words = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    isNamed: words.includes('Mail the seed list'),
    posted: ctx.jobs.posted,
    open: await ctx.readOpen(),
  }).toStrictEqual({ isNamed: false, posted: [], open: [] });
});
