import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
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

test('it ends a take-over a minute after its page closed', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.close();
  ctx.clock.advance(59_000);

  await ctx.runWorker('computer.stay-awake');

  const early = await ctx.user.act('computer.read', {});

  ctx.clock.advance(1000);

  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readHeard();

  expect(early).toMatchObject({ value: { hold: { sinceMs: expect.any(Number) } } });

  expect(heard).toContainEqual(
    expect.objectContaining({
      type: 'computer.handedBack',
      value: expect.objectContaining({ how: 'closed', minutes: 1 }),
    }),
  );
});

test('it leaves the take-over with the page that took over after the first closed', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: first.connectionID });

  first.close();

  const second = await ctx.openPage();
  const taken = await ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  ctx.clock.advance(120_000);

  await ctx.runWorker('computer.stay-awake');

  const handed = await ctx.user.act('computer.hand-back', { connectionID: second.connectionID });
  const ran = await ctx.assistant.act('computer.run', { command: 'ls' });

  expect(second.news[0]).toStrictEqual({ kind: 'control', holder: 'nobody' });
  expect([taken.kind, handed.kind, ran.kind]).toStrictEqual(['done', 'done', 'done']);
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

test('it leaves out the title of the window in front when nobody handed the desktop back', async () => {
  const ctx = await setupTest();

  await ctx.open();

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  ctx.desktop.front = { kind: 'other', window: '0x1', title: 'a title of a program' };

  ctx.clock.advance(30 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readHeard();

  expect(heard.at(-1)).toMatchObject({ value: { how: 'idle', front: 'another window' } });
  expect(JSON.stringify(heard.at(-1))).not.toContain('a title of a program');
});

test('it keeps the desktop open for 30 minutes after a long take-over', async () => {
  const ctx = await setupTest();

  await ctx.open();

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  ctx.clock.advance(25 * 60_000);
  page.receive(new Uint8Array([4, 1, 0, 0, 0, 0, 0, 97]));
  ctx.clock.advance(25 * 60_000);

  await ctx.runWorker('computer.stay-awake');
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  page.close();
  ctx.clock.advance(60_000);

  await ctx.runWorker('computer.stay-awake');

  const soon = ctx.readAsked();

  ctx.clock.advance(30 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  expect([soon.includes('end'), ctx.readAsked().includes('end')]).toStrictEqual([false, true]);
});

test('it leaves the desktop with a page that took over while the first was ending', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.runWorker('computer.stay-awake');

  const first = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: first.connectionID });

  first.close();
  ctx.clock.advance(60_000);

  const guest = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => (ask.kind === 'hand-back' ? guest.promise : null);

  const round = ctx.runWorker('computer.stay-awake');

  await waitFor(() => {
    expect(ctx.readAsked()).toContain('hand-back');
  });

  const second = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  guest.resolve(null);

  await round;

  expect(second.news.at(-1)).toStrictEqual({ kind: 'control', holder: 'here' });
});
