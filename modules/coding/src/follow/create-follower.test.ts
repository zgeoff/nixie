import { expect, test } from 'bun:test';
import { z } from 'zod';
import { startCodingHost } from '../test-utils/start-coding-host.ts';
import type { CodingHost } from '../test-utils/start-coding-host.ts';

async function setupTest() {
  const ctx = await startCodingHost();

  const envelope = z.object({ kind: z.string(), clear: z.record(z.string(), z.unknown()) });
  const logged = z.array(z.object({ envelope }));

  await ctx.connect();

  return {
    ...ctx,

    // What each save of the place in the trail keeps, oldest first.
    readPlaces: async () => {
      const text = await ctx.readLoggedText();

      return logged
        .parse(JSON.parse(text))
        .map((event) => event.envelope)
        .filter((event) => event.kind === 'coding.trail-read')
        .map((event) => event.clear);
    },

    // Moves the trail on by one event that nixie keeps nothing of, and reads it.
    followTouch: async (sessionID: string) => {
      ctx.outside.changeSession(sessionID, {});

      await ctx.runWorker('coding.follow');
    },
  } satisfies CodingHost & Record<string, unknown>;
}

test('it saves its place in a busy trail once in ten minutes, marked as routine', async () => {
  const ctx = await setupTest();

  await ctx.start('home');
  await ctx.runWorker('coding.follow');

  const started = await ctx.readPlaces();

  for (let count = 0; count < 5; count += 1) {
    await ctx.followTouch('session-1');
  }

  const busy = await ctx.readPlaces();

  await ctx.advance(600_000);
  await ctx.followTouch('session-1');

  const later = await ctx.readPlaces();

  expect({ busy: busy.length - started.length, later: later.slice(busy.length) }).toStrictEqual({
    busy: 0,
    later: [{ cursor: '7', routine: true }],
  });
});

test('it tells the thread once of an event that it reads again after a restart', async () => {
  const ctx = await setupTest();

  await ctx.start('home');
  await ctx.runWorker('coding.follow');

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.runWorker('coding.follow');
  await ctx.restart();
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { text: 'The hinge is missing.' } }]);
});

test('it tells nothing, after a restart, of what a session said before it was joined', async () => {
  const ctx = await setupTest();

  await ctx.start('home');
  await ctx.runWorker('coding.follow');

  ctx.outside.addSession({ sessionID: 'session-9', name: 'Oil the lock' });
  ctx.outside.say('session-9', { kind: 'note', label: 'blocked', text: 'No oil is left.' });

  await ctx.runWorker('coding.follow');
  await ctx.join('home', 'Oil the lock');
  await ctx.runWorker('coding.follow');
  await ctx.restart();
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toStrictEqual([]);
});
