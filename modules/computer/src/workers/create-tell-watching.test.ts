import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openUserPage } from '../test-utils/open-user-page.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

// A computer that the assistant in the conversation used last, so that the conversation hears of it.
async function setupTest() {
  const host = await startComputerHost();

  await host.assistant.act('computer.run', { command: 'ls' });

  return host;
}

test('it tells the assistant that the user watches and then that nobody does, once each, and starts a turn', async () => {
  const ctx = await setupTest();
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
  const ctx = await setupTest();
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
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  page.close();

  await ctx.openPage();
  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toHaveLength(1);
});

test('it says nothing while a page that loads again has asked for the live view and not opened it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  page.close();

  const watched = await ctx.user.act('computer.watch', {});

  invariant(watched.kind === 'done', 'the live view opens');

  await ctx.runWorker('computer.tell-watching');

  await openUserPage(ctx.computer.watch, watched.value);

  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([{ value: { isWatched: true } }]);
});

test('it says nothing while the desktop connects for a page that loaded again', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  page.close();

  const watched = await ctx.user.act('computer.watch', {});

  invariant(watched.kind === 'done', 'the live view opens');

  const opened = openUserPage(ctx.computer.watch, watched.value);

  await ctx.runWorker('computer.tell-watching');

  await opened;

  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([{ value: { isWatched: true } }]);
});

test('it tells that nobody watches a minute after a page asked for the live view and never opened it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  page.close();

  await ctx.user.act('computer.watch', {});

  ctx.clock.advance(60_000);

  await ctx.runWorker('computer.tell-watching');

  const early = await ctx.readHeard();

  ctx.clock.advance(1);

  await ctx.runWorker('computer.tell-watching');

  const late = await ctx.readHeard();

  expect(early).toMatchObject([{ value: { isWatched: true } }]);
  expect(late).toMatchObject([{ value: { isWatched: true } }, { value: { isWatched: false } }]);
});

test('it tells that nobody watches once the page that loaded again closes before it shows the desktop', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  page.close();

  const watched = await ctx.user.act('computer.watch', {});

  invariant(watched.kind === 'done', 'the live view opens');

  const handlers = ctx.computer.watch.open(watched.value, {
    sessionID: 'laptop',
    send: () => true,
    readWaitingBytes: () => 0,
    close: () => {},
  });

  handlers.closed();

  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([{ value: { isWatched: true } }, { value: { isWatched: false } }]);
});

test('it says nothing of a page that asked for the live view and never opened it', async () => {
  const ctx = await setupTest();

  await ctx.user.act('computer.watch', {});
  await ctx.runWorker('computer.tell-watching');

  ctx.clock.advance(60_001);

  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toBeEmpty();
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
  const ctx = await setupTest();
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

test('it reports the last viewer leaving even when a preview request is still in flight', async () => {
  const ctx = await startComputerHost();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');
  await ctx.user.act('computer.watch', { preview: true });

  page.close();

  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([{ value: { isWatched: true } }, { value: { isWatched: false } }]);
});
