import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it keeps a stretch under a title, with what each tool returned, and counts what it holds', async () => {
  const ctx = await startMomentHost({ startMs: 5000 });
  const first = await ctx.post('How is the bean bed?');

  await ctx.look('the bean bed');

  const last = await ctx.say('It is dry.');

  await ctx.post('Thanks.');

  const kept = await ctx.keep(first, last, { title: 'The dry bed' });
  const page = await ctx.read(kept.momentID);

  expect(kept).toStrictEqual({ momentID: expect.any(String), version: 1, keptThisWeek: 1 });

  expect(page).toStrictEqual({
    momentID: kept.momentID,
    title: 'The dry bed',
    isTitleYours: false,
    version: 1,
    state: 'active',
    threadID: 'home',
    keptAtMs: 5000,
    editedAtMs: null,
    first: { subject: first, atMs: 5000 },
    last: { subject: last, atMs: 5000 },
    recordCount: 3,
    note: null,
    reflections: [],
    items: [],
    entries: [
      { messageID: first.id, who: 'user', atMs: 5000, text: 'How is the bean bed?', isCut: false },
      {
        actionID: expect.any(String),
        name: 'garden_look',
        outcome: 'done',
        atMs: 5000,
        input: '{"bed":"the bean bed"}',
        result: 'the bean bed is dry',
        isCut: false,
      },
      { messageID: last.id, who: 'assistant', atMs: 5000, text: 'It is dry.', isCut: false },
    ],
    next: null,
  });
});

test('it reads a kept tool use whole after the result it was copied from expired', async () => {
  const ctx = await startMomentHost({ resultsKeptMs: 1000 });
  const look = await ctx.look('the bean bed');
  const kept = await ctx.keep(look, look);

  ctx.clock.advance(5000);

  await ctx.host().runWorker('kernel.result-expiry');

  const action = await ctx.host().readActionPayloads(look.id);
  const page = await ctx.read(kept.momentID);

  expect({ expired: action.settled?.kind, entries: page.entries }).toMatchObject({
    expired: 'erased',
    entries: [{ input: '{"bed":"the bean bed"}', result: 'the bean bed is dry' }],
  });
});

test('it keeps the name alone of a tool use that runs still or whose words are gone', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.look('the pond', 'home', { outcome: null, result: null });
  const last = await ctx.look('the shed', 'home', { input: null, result: null });
  const kept = await ctx.keep(first, last);
  const page = await ctx.read(kept.momentID);

  expect(page.entries).toMatchObject([
    { outcome: null, input: null, result: null },
    { outcome: 'done', input: null, result: null },
  ]);
});

test('it refuses a stretch with an edge on another thread', async () => {
  const ctx = await startMomentHost();
  const own = await ctx.post('How is the bean bed?');
  const other = await ctx.post('Draw the plan.', 'plan');
  const look = await ctx.look('the pond', 'plan');
  const message = await ctx.actAs('home', 'moments.keep', { first: own, last: other, title: 'A' });
  const toolUse = await ctx.actAs('home', 'moments.keep', { first: own, last: look, title: 'A' });

  expect([message, toolUse]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'not-on-your-thread' } },
    { kind: 'refused', refusal: { kind: 'not-on-your-thread' } },
  ]);
});

test('it refuses a stretch whose last edge comes before the first', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('How is the bean bed?');
  const last = await ctx.say('It is dry.');
  const kept = await ctx.actAs('home', 'moments.keep', { first: last, last: first, title: 'A' });

  expect(kept).toMatchObject({ kind: 'refused', refusal: { kind: 'wrong-order' } });
});

test.each([
  { name: 'a title of spaces', title: '  ' },
  { name: 'a title longer than 120 characters', title: 'a'.repeat(121) },
])('it refuses $name', async (row) => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');

  const kept = await ctx.actAs('home', 'moments.keep', {
    first: message,
    last: message,
    title: row.title,
  });

  expect(kept).toMatchObject({ kind: 'invalid' });
});

test('it tells the conversation, and only it, of a moment that a task kept', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('Draw the plan.', 'plan');
  const kept = await ctx.keep(message, message, { threadID: 'plan', title: ' The\n plan ' });
  const told = await ctx.readTold();

  expect(told).toStrictEqual([
    `Another of your tasks (Garden plan) kept a moment: The plan. Moment ${kept.momentID}. Moments kept this week: 1.`,
  ]);
});

test("it takes back what it told of a task's moment once the task is forgotten", async () => {
  const ctx = await startMomentHost();
  const task = await ctx.nameTask('plan', 'Quince plan');
  const message = await ctx.post('Draw the plan.', 'plan');

  await ctx.keep(message, message, { threadID: 'plan', title: 'The plan' });
  await ctx.you('garden.pull', { plant: task });

  const told = await ctx.readTold();

  expect(told).toStrictEqual([expect.stringContaining('Quince plan')]);
});

test('it tells the conversation nothing of a moment that it kept itself', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');

  await ctx.keep(message, message);

  const told = await ctx.readTold();

  expect(told).toStrictEqual([]);
});
