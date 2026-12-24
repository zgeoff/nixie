import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { askAbout } from '../test-utils/ask-about.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });

  const open = () => host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });
  const readAsked = () => host.desktop.asked.map((ask) => ask.kind);

  return { ...host, open, readAsked };
}

test('it keeps the desktop open for 30 minutes after an act, and then ends its guest', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.runWorker('computer.stay-awake');

  const during = ctx.desktop.connections.size;

  ctx.clock.advance(29 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  const late = ctx.readAsked();

  ctx.clock.advance(60_000);

  await ctx.runWorker('computer.stay-awake');

  expect([during, late, ctx.readAsked(), ctx.desktop.connections.size]).toStrictEqual([
    1,
    ['open'],
    ['open', 'end'],
    0,
  ]);
});

test('it keeps the desktop open while a card waits for an act on what it shows', async () => {
  const ctx = await setupTest({ policy: askAbout('computer.run') });

  await ctx.open();
  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.runWorker('computer.stay-awake');

  ctx.clock.advance(5 * 60 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  expect(ctx.readAsked()).toStrictEqual(['open']);
  expect(ctx.desktop.connections.size).toBe(1);
});

test('it starts no new guest for nobody once one ended by itself', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.runWorker('computer.stay-awake');

  ctx.desktop.end();

  await waitForQuiet();

  await ctx.runWorker('computer.stay-awake');

  expect(ctx.desktop.connections.size).toBe(0);
});

test('it ends a take-over that nobody used for 30 minutes', async () => {
  const ctx = await setupTest();

  await ctx.open();

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  ctx.clock.advance(29 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  const early = await ctx.user.act('computer.read', {});

  ctx.clock.advance(60_000);

  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readHeard();

  expect(early).toMatchObject({ value: { hold: { sinceMs: expect.any(Number) } } });

  expect(heard.at(-1)).toMatchObject({
    type: 'computer.handedBack',
    value: { how: 'idle', minutes: 30, front: 'browser tab t1' },
  });

  expect(JSON.stringify(heard)).not.toContain('what the window says');
});

test('it ends a take-over that a restart of nixie cut off', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const next = await ctx.restartComputer();

  await next.runWorker('computer.stay-awake');

  const heard = await next.readHeard();
  const ran = await next.assistant.act('computer.run', { command: 'ls' });

  expect(heard.at(-1)).toMatchObject({ value: { how: 'lost' }, wakes: true });
  expect(ran.kind).toBe('done');
});

test('it tells the assistant that nobody watches any more, once', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.close();

  await ctx.runWorker('computer.stay-awake');
  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([{ value: { isWatched: true } }, { value: { isWatched: false } }]);
});

test('it says nothing of a page that loaded again', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.close();

  await ctx.openPage();
  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readHeard();

  expect(heard).toHaveLength(1);
});
