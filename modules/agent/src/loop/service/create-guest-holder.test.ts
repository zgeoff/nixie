import { expect, test } from 'bun:test';
import { createFakeGuests } from '../test-utils/create-fake-guests.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const guests = createFakeGuests();

  const garden = await startGarden({ ...options, guests });

  return { ...garden, guests };
}

test('it runs each request of a step in one sandbox, and closes it once the step ends', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  expect({ requests: ctx.requests.length, log: ctx.guests.log }).toStrictEqual({
    requests: 2,
    log: ['open bed 1', 'close bed 1'],
  });
});

test('it opens the same sandbox again for the next turn', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Hi again.');
  await ctx.settle();

  expect(ctx.guests.log).toStrictEqual(['open bed 1', 'close bed 1', 'open bed 1', 'close bed 1']);
});

test('it closes the sandbox when the model fails and the turn waits', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'the queue is long' } });

  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.guests.log).toStrictEqual(['open bed 1', 'close bed 1']);
});

test('it closes the sandbox when the step throws', async () => {
  const ctx = await setupTest({
    onRequestEnded: () => {
      throw new Error('the count failed');
    },
  });

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.guests.log).toStrictEqual(['open bed 1', 'close bed 1']);
});

test('it closes the sandbox when the user interrupts the turn', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ text: 'Let me think.' });

  await ctx.say('Hi.');

  await held.entered;

  await ctx.interrupt();
  await ctx.settle();

  expect(ctx.guests.log).toStrictEqual(['open bed 1', 'close bed 1']);
});

test('it closes the sandbox of a stopped run and gives it up', async () => {
  const ctx = await setupTest();

  await ctx.plant('peas');

  const held = ctx.scriptHeld({ text: 'Let me think.' });

  await ctx.sayTo('peas', 'Hi.');

  await held.entered;

  await ctx.stopRun('peas');
  await ctx.settle();

  expect(ctx.guests.log).toStrictEqual(['open peas 1', 'remove peas', 'close peas 1']);
});

test('it closes the sandbox when nixie is paused during a request', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ text: 'Let me think.' });

  await ctx.say('Hi.');

  await held.entered;

  await ctx.pause();

  held.release();

  await ctx.settle();

  expect(ctx.guests.log).toStrictEqual(['open bed 1', 'close bed 1']);
});

test('it closes the sandbox when the host stops', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ text: 'Let me think.' });

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');

  await held.entered;

  await ctx.restart();

  expect(ctx.guests.log).toStrictEqual(['open bed 1', 'close bed 1', 'open bed 1', 'close bed 1']);
});

test('it opens a sandbox of its own for each thread, though both ask at once', async () => {
  const ctx = await setupTest({ slots: 2 });

  await ctx.plant('peas');

  const bed = ctx.scriptHeld({ text: 'One.' });
  const peas = ctx.scriptHeld({ text: 'Two.' });

  await ctx.say('Hi.');

  await bed.entered;

  await ctx.sayTo('peas', 'Hi.');

  await peas.entered;

  expect(ctx.guests.log).toStrictEqual(['open bed 1', 'open peas 2']);
});

test('it opens a sandbox of its own for the transcript that a fresh start opens', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.guests.log).toStrictEqual([
    'open bed 1',
    'close bed 1',
    `open ${String(ctx.requests[1]?.cacheKey)} 2`,
    `close ${String(ctx.requests[1]?.cacheKey)} 2`,
  ]);
});

test('it gives up the sandbox of a transcript once a compaction opens another in the same step', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  ctx.script({ text: 'One.', usage }, { text: 'The peas are in.' }, { text: 'Two.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.guests.log.length = 0;

  await ctx.say('Hi again.');
  await ctx.settle();

  const after = String(ctx.requests[2]?.cacheKey);

  expect(ctx.guests.log).toStrictEqual([
    'open bed 1',
    'remove bed',
    'close bed 1',
    `open ${after} 2`,
    `close ${after} 2`,
  ]);
});

test('it gives up the sandbox of a transcript once a rebuild opens another in the same step', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overflow', detail: 'prompt is too long' } }, { text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const after = String(ctx.requests[1]?.cacheKey);

  expect(ctx.guests.log).toStrictEqual([
    'open bed 1',
    'remove bed',
    'close bed 1',
    `open ${after} 2`,
    `close ${after} 2`,
  ]);
});

test.each([{ error: 'sandbox' }, { error: 'out_of_memory' }] as const)(
  'it gives up a sandbox whose request ended with $error, and the next request gets a new one',
  async (row) => {
    const ctx = await setupTest();

    ctx.script({ fail: { error: row.error, detail: 'it broke' } }, { text: 'Hello.' });

    await ctx.say('Hi.');
    await ctx.settle();

    ctx.clock.advance(60_000);

    await ctx.settle();

    expect(ctx.guests.log).toStrictEqual([
      'open bed 1',
      'remove bed',
      'close bed 1',
      'open bed 2',
      'close bed 2',
    ]);
  },
);

test('it ends an interrupted turn whose sandbox never opens as interrupted, and keeps the sandbox', async () => {
  const ctx = await setupTest();

  const asked = Promise.withResolvers<void>();

  ctx.guests.opening = (signal) => {
    const aborted = Promise.withResolvers<void>();

    signal?.addEventListener('abort', () => {
      aborted.reject(new Error('the wait was called off'));
    });

    asked.resolve();

    return aborted.promise;
  };

  await ctx.say('Hi.');

  await asked.promise;

  await ctx.interrupt();
  await ctx.settle();

  expect({ ends: ctx.turnEnds.map((end) => end.outcome), log: ctx.guests.log }).toStrictEqual({
    ends: ['interrupted'],
    log: [],
  });
});

test('it gives up the sandboxes of a thread that ended', async () => {
  const ctx = await setupTest();

  await ctx.plant('peas');

  ctx.script({ text: 'One.' });

  await ctx.sayTo('peas', 'Hi.');
  await ctx.settle();
  await ctx.finish('peas', 'ended');

  expect(ctx.guests.log).toStrictEqual(['open peas 1', 'close peas 1', 'remove peas']);
});

test('it keeps the sandbox of a thread that stays open', async () => {
  const ctx = await setupTest();

  await ctx.plant('peas');

  ctx.script({ text: 'One.' });

  await ctx.sayTo('peas', 'Hi.');
  await ctx.settle();
  await ctx.finish('peas', 'open');

  expect(ctx.guests.log).toStrictEqual(['open peas 1', 'close peas 1']);
});

test('it refuses a generic forget that would bypass transcript cleanup', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const forgotten = await ctx.forgetTranscript('bed');

  expect(forgotten).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', endedBy: 'agent' },
  });
});

test('it gives up the sandbox of each transcript when the transcript is erased', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.say('Hi.');
  await ctx.settle();

  ctx.guests.log.length = 0;

  await ctx.eraseTranscript('bed');

  expect(ctx.guests.log).toStrictEqual([
    'remove bed',
    `remove ${String(ctx.requests[1]?.cacheKey)}`,
  ]);
});
