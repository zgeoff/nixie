import { expect, test } from 'bun:test';
import { startTestBoard } from '../questions/test-utils/start-test-board.ts';

test('it tells the distribution once of an approval, with what the rules judged', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  await ctx.approve();

  expect(ctx.outside.heard).toStrictEqual([
    {
      questionID: expect.any(String),
      actionID,
      choice: 'approve',
      answeredBy: { id: 'owner', label: 'Owner' },
      atMs: 1_000_000,
      reason: { text: 'pins ask', credits: [], detail: { answerTakes: 'none' } },
      asked: {
        actor: { id: 'owner', label: 'Owner' },
        operation: 'board.pin',
        input: { text: 'beans', place: 'left' },
        inputDigest: expect.any(String),
        contentArgs: ['text'],
        impact: {
          changesData: true,
          undoable: true,
          destinations: [],
          contacts: [],
          widensAccess: false,
          uses: [{ type: 'board.place', id: 'left' }],
        },
        effects: ['board.pin'],
        cause: [{ type: 'board.card', id: 'page-1' }],
        atMs: 1_000_000,
      },
    },
  ]);
});

test('it tells the distribution of an approval the user edited, with nothing the rules judged', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');
  await ctx.approve([{ path: ['text'], value: 'peas' }]);

  expect(ctx.outside.heard.map((ask) => ({ choice: ask.choice, asked: ask.asked }))).toStrictEqual([
    { choice: 'approve', asked: null },
  ]);
});

test('it tells the distribution of a rejection, with what the rules would judge', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');
  await ctx.reject('not today');

  expect(
    ctx.outside.heard.map((ask) => ({
      choice: ask.choice,
      operation: ask.asked?.operation,
      input: ask.asked?.input,
    })),
  ).toStrictEqual([
    { choice: 'reject', operation: 'board.pin', input: { text: 'beans', place: 'left' } },
  ]);
});

test('it tells the distribution of nothing for a card that was put off', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');

  const card = await ctx.readCard();

  await ctx.you.act('kernel.answer', { ...card, choice: 'later', laterUntilMs: 2_000_000 });

  expect(ctx.outside.heard).toStrictEqual([]);
});

test('it keeps an approval whose hook throws, rolls back what the hook wrote and shows the fault', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.hear = () => Promise.reject(new Error('the tally is full'));

  await ctx.approve();

  const result = await ctx.readResult(actionID);
  const counted = await ctx.testHost.readKindPayloads('board.answer-counted');
  const failing = await ctx.readFailing();

  expect({ result: result?.kind, counted, failing }).toStrictEqual({
    result: 'done',
    counted: [],
    failing: [
      {
        worker: 'kernel.on-answered',
        times: 1,
        sinceMs: 1_000_000,
        reason: 'the tally is full',
        notRetried: true,
      },
    ],
  });
});

test('it keeps an approval whose hook waits outside the database, and calls it once', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.hear = () => new Promise(() => {});

  await ctx.approve();

  const result = await ctx.readResult(actionID);
  const failing = await ctx.readFailing();

  expect({ result: result?.kind, heard: ctx.outside.heard.length, failing }).toMatchObject({
    result: 'done',
    heard: 1,
    failing: [{ worker: 'kernel.on-answered', reason: expect.stringContaining('waited') }],
  });
});

test('it keeps a rejection whose hook throws', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.hear = () => Promise.reject(new Error('the tally is full'));

  await ctx.reject('not today');

  const result = await ctx.readResult(actionID);
  const failing = await ctx.readFailing();

  expect({ result, failing: failing.length }).toStrictEqual({
    result: { kind: 'rejected', actionID, byActorID: 'owner', note: 'not today' },
    failing: 1,
  });
});

test('it takes the fault off once the hook hears another answer', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');

  ctx.outside.hear = () => Promise.reject(new Error('the tally is full'));

  await ctx.approve();

  ctx.outside.hear = () => Promise.resolve();

  await ctx.pin('peas');
  await ctx.approve();

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([]);
});

test('it tells the distribution once of an approval that was held over a restart, at the time it was given', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');
  await ctx.you.act('kernel.pause', {});
  await ctx.approve();

  const heardWhileHeld = ctx.outside.heard.length;

  ctx.testHost.clock.advance(60_000);

  const next = await ctx.testHost.restart(ctx.rebuild());

  await next.capability().act('kernel.resume', {});
  await next.runWorker('kernel.due');
  await next.runWorker('kernel.due');

  expect({
    heardWhileHeld,
    heard: ctx.outside.heard.map((ask) => ({ choice: ask.choice, atMs: ask.atMs })),
  }).toStrictEqual({
    heardWhileHeld: 0,
    heard: [{ choice: 'approve', atMs: 1_000_000 }],
  });
});

test('it opens the card again for a held approval whose passkey ended, and tells the distribution nothing', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');
  await ctx.you.act('kernel.pause', {});
  await ctx.approve();

  ctx.outside.isSignedOut = true;

  await ctx.you.act('kernel.resume', {});
  await ctx.testHost.runWorker('kernel.due');

  const card = await ctx.readCard();

  expect({ card, heard: ctx.outside.heard }).toStrictEqual({
    card: { questionID: expect.any(String), seenDescriptionVersion: expect.any(String) },
    heard: [],
  });
});

test('it names on a closed card what the answer was given in', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');
  await ctx.approve();

  const closed = await ctx.you.act('kernel.questions', { state: 'answered' });

  expect(closed).toMatchObject({
    value: [{ state: { kind: 'answered', answeredFrom: { type: 'board.card', id: 'page-1' } } }],
  });
});
