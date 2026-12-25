import { expect, test } from 'bun:test';
import type { GuestReply } from '@heynixie/computer-wire';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildControl } from '../test-utils/build-control.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', { title: 'Tides', controls: [buildControl()] });

  const open = async () => {
    const opened = await host.assistant.act('computer.browser-open', {
      url: 'https://tide.example/',
    });

    invariant(opened.kind === 'done', 'the page opens');

    return opened.value;
  };

  return { ...host, open };
}

test('it gives the desktop to the page that asks, and tells the assistant', async () => {
  const ctx = await setupTest();

  await ctx.open();

  const page = await ctx.openPage();
  const taken = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  expect(taken).toMatchObject({ kind: 'done', value: { takenOverAtMs: ctx.clock.now() } });
  expect(page.news.at(-1)).toStrictEqual({ kind: 'control', holder: 'here' });

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([
    { type: 'computer.takenOver', value: { ownerName: 'Marlow' }, wakes: false },
  ]);
});

test('it keeps each new act of the assistant waiting until the computer comes back', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const refused = await ctx.assistant.act('computer.browser-reload', { tabID: view.tabID });
  const read = await ctx.assistant.act('computer.browser-read', { tabID: view.tabID });

  const clicked = ctx.assistant.act('computer.browser-click', {
    viewID: view.viewID,
    control: 'E1',
  });

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'take-over', 'read']);
  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
  expect(read.kind).toBe('done');

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const waited = await clicked;

  expect(waited).toMatchObject({ kind: 'sending' });

  await waitFor(() => {
    expect(ctx.desktop.asked.map((ask) => ask.kind)).toContain('click');
  });
});

test('it refuses a command that waited out a take-over, which may have changed files', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['take-over', 'hand-back']);
});

test('it waits for the act under way to end first', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  const act = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => (ask.kind === 'open' ? act.promise : null);

  const opened = ctx.open();

  await waitFor(() => {
    expect(ctx.desktop.asked).toHaveLength(1);
  });

  const taken = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open']);

  act.resolve(null);

  const results = await Promise.all([opened, taken]);

  expect(results[1].kind).toBe('done');
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'take-over']);
});

test('it refuses a second page while the first holds the desktop', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage();
  const second = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: first.connectionID });

  const refused = await ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'held' } });
  expect(second.news.at(-1)).toStrictEqual({ kind: 'control', holder: 'elsewhere' });
});

test('it answers the page that holds the desktop already with when it took over', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const first = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  invariant(first.kind === 'done', 'the page takes over');

  const heard = await ctx.readHeard();

  ctx.clock.advance(5000);

  const second = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  const heardAfter = await ctx.readHeard();

  expect(second).toMatchObject({ kind: 'done', value: first.value });
  expect(heardAfter).toStrictEqual(heard);
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['take-over']);
});

test('it takes over once when a page asks twice at the same moment', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  const guest = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => (ask.kind === 'take-over' ? guest.promise : null);

  const taking = [
    ctx.user.act('computer.take-over', { connectionID: page.connectionID }),
    ctx.user.act('computer.take-over', { connectionID: page.connectionID }),
  ];

  await waitForQuiet();

  guest.resolve(null);

  const taken = await Promise.all(taking);
  const heard = await ctx.readHeard();

  expect(taken.map((result) => result.kind)).toStrictEqual(['done', 'done']);
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['take-over']);
  expect(heard.map((told) => told.type)).toStrictEqual(['computer.takenOver']);
});

test('it gives the desktop to a new page once the one that held it closed', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: first.connectionID });

  first.close();

  const second = await ctx.openPage();
  const taken = await ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  expect(taken.kind).toBe('done');
  expect(second.news.at(-1)).toStrictEqual({ kind: 'control', holder: 'here' });
});

test('it goes on with the same take-over when the page that held the desktop loads again', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.hand-over', { reason: 'The bank wants a code' });

  const first = await ctx.openPage();
  const taken = await ctx.user.act('computer.take-over', { connectionID: first.connectionID });

  invariant(taken.kind === 'done', 'the page takes over');

  ctx.clock.advance(600_000);
  first.close();

  const second = await ctx.openPage();
  const again = await ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  ctx.clock.advance(5000);

  const handed = await ctx.user.act('computer.hand-back', { connectionID: second.connectionID });
  const heard = await ctx.readHeard();
  const log = await ctx.readOpenedLog();

  const threads = log
    .filter((event) => event.envelope.kind === 'computer.taken-over')
    .map((event) => event.envelope.clear);

  expect(threads).toMatchObject([{ thread: 'conversation' }, { thread: 'conversation' }]);
  expect(again).toMatchObject({ kind: 'done', value: taken.value });
  expect(handed).toMatchObject({ kind: 'done', value: { heldForMs: 605_000 } });

  expect(heard).toMatchObject([
    { type: 'computer.takenOver' },
    { type: 'computer.handedBack', value: { seconds: 605 } },
  ]);
});

test('it tells the desktop which take-over is new and which goes on in another page', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: first.connectionID });

  first.close();

  const second = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: second.connectionID });
  await ctx.user.act('computer.hand-back', { connectionID: second.connectionID });
  await ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  expect(ctx.desktop.asked).toStrictEqual([
    { kind: 'take-over', isGoingOn: false },
    { kind: 'take-over', isGoingOn: true },
    { kind: 'hand-back' },
    { kind: 'take-over', isGoingOn: false },
  ]);
});

test('it refuses a page whose live view is closed', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.close();

  const refused = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'page-closed' } });
});

test('it lets the assistant go on when the desktop could not change hands', async () => {
  const ctx = await setupTest();

  await ctx.open();

  const page = await ctx.openPage();

  ctx.desktop.reply = (ask) =>
    ask.kind === 'take-over'
      ? { kind: 'stopped', reason: 'failed', mayHaveActed: false, front: null }
      : null;

  const taken = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  const ran = await ctx.assistant.act('computer.run', { command: 'ls' });

  expect(taken).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ran.kind).toBe('done');
});

test('it takes over while nixie is paused', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('kernel.pause', {});

  const taken = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  expect(taken.kind).toBe('done');
});

test('it holds the desktop although the take-over before it ended while the page asked', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();
  const first = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: first.connectionID });

  first.close();
  ctx.clock.advance(60_000);

  const second = await ctx.openPage();

  const guest = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => (ask.kind === 'take-over' ? guest.promise : null);

  const taking = ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  await waitFor(() => {
    expect(ctx.desktop.asked.filter((ask) => ask.kind === 'take-over')).toHaveLength(2);
  });

  await ctx.runWorker('computer.stay-awake');

  guest.resolve(null);

  const taken = await taking;

  void ctx.assistant.act('computer.browser-click', { viewID: view.viewID, control: 'E1' });

  await waitForQuiet();

  expect(taken.kind).toBe('done');
  expect(ctx.desktop.asked.map((ask) => ask.kind)).not.toContain('click');
});

test('it holds the desktop although another page that asked at once failed', async () => {
  const ctx = await setupTest();
  const view = await ctx.open();
  const first = await ctx.openPage();
  const second = await ctx.openPage();

  const guest = Promise.withResolvers<GuestReply>();
  const replies = [guest.promise];

  ctx.desktop.reply = (ask) => (ask.kind === 'take-over' ? (replies.shift() ?? null) : null);

  const failing = ctx.user.act('computer.take-over', { connectionID: first.connectionID });
  const taking = ctx.user.act('computer.take-over', { connectionID: second.connectionID });

  await waitForQuiet();

  guest.resolve({
    kind: 'stopped',
    reason: 'failed',
    mayHaveActed: false,
    front: null,
  });

  await failing;

  const taken = await taking;

  void ctx.assistant.act('computer.browser-click', { viewID: view.viewID, control: 'E1' });

  await waitForQuiet();

  expect(taken.kind).toBe('done');
  expect(ctx.desktop.asked.map((ask) => ask.kind)).not.toContain('click');
});
