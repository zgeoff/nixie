import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });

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
    { type: 'computer.watched', value: { ownerName: 'Marlow', isWatched: true }, wakes: false },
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

  const ran = ctx.assistant.act('computer.run', { command: 'ls' });

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'take-over', 'read']);
  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
  expect(read.kind).toBe('done');

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const waited = await ran;

  expect(waited).toMatchObject({ kind: 'sending' });

  await waitFor(() => {
    expect(ctx.desktop.asked.map((ask) => ask.kind)).toContain('run');
  });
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
      ? { kind: 'stopped', reason: 'failed', mayHaveActed: false, page: null, front: null }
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
