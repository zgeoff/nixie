import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it tells the assistant that the user watches and then that nobody does, once each, and starts a turn', async () => {
  const ctx = await startComputerHost();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');
  await ctx.runWorker('computer.tell-watching');

  page.close();

  await ctx.runWorker('computer.tell-watching');
  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([
    { value: { ownerName: 'Marlow', isWatched: true }, wakes: true },
    { value: { ownerName: 'Marlow', isWatched: false }, wakes: true },
  ]);
});

test('it tells the assistant of the first page that opens and of the last that closes', async () => {
  const ctx = await startComputerHost();
  const first = await ctx.openPage();
  const second = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  first.close();

  await ctx.runWorker('computer.tell-watching');

  const whileWatched = await ctx.readHeard();

  second.close();

  await ctx.runWorker('computer.tell-watching');

  const after = await ctx.readHeard();

  expect(whileWatched).toMatchObject([{ value: { isWatched: true } }]);
  expect(after).toMatchObject([{ value: { isWatched: true } }, { value: { isWatched: false } }]);
});

test('it says nothing of a page that loaded again', async () => {
  const ctx = await startComputerHost();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  page.close();

  await ctx.openPage();
  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toHaveLength(1);
});

test('it says nothing of a page that tries again while the desktop moves', async () => {
  const ctx = await startComputerHost();

  // the desktop has a disk to move
  await ctx.assistant.act('computer.run', { command: 'ls' });

  ctx.desktop.reply = (ask) => (ask.kind === 'end' ? new Promise(() => {}) : null);

  const next = await ctx.restartComputer({ image: 'computer:2' });

  await next.runWorker('sandboxes.clean-up');

  void next.runWorker('sandboxes.carry-over.computer.desktop');

  await waitFor(() => {
    expect(ctx.desktop.asked.at(-1)?.kind).toBe('end');
  });

  const first = await next.openPage();

  await next.runWorker('computer.tell-watching');

  const second = await next.openPage();

  await next.runWorker('computer.tell-watching');

  const heard = await next.readHeard();

  expect([first.news, second.news]).toStrictEqual([[{ kind: 'moving' }], [{ kind: 'moving' }]]);
  expect(heard).toBeEmpty();
});

test('it waits 2 seconds after a hand-back', async () => {
  const ctx = await startComputerHost();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');
  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  page.close();
  ctx.clock.advance(1999);

  await ctx.runWorker('computer.tell-watching');

  const early = await ctx.readHeard();

  ctx.clock.advance(1);

  await ctx.runWorker('computer.tell-watching');

  const late = await ctx.readHeard();

  expect(early.at(-1)).toMatchObject({ type: 'computer.handedBack' });
  expect(late.at(-1)).toMatchObject({ value: { isWatched: false } });
});
