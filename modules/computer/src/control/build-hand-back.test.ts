import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { denyHost } from '../test-utils/deny-host.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });

  await host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  const page = await host.openPage();

  await host.user.act('computer.take-over', { connectionID: page.connectionID });

  return { ...host, page };
}

test('it tells the assistant which sites and tabs are open, and what is in front', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(120_000);

  const handed = await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });

  expect(handed).toMatchObject({ kind: 'done', value: { heldForMs: 120_000 } });
  expect(ctx.page.news.at(-1)).toStrictEqual({ kind: 'control', holder: 'nobody' });

  const heard = await ctx.readHeard();

  expect(heard.at(-1)).toMatchObject({
    type: 'computer.handedBack',
    value: {
      ownerName: 'Marlow',
      how: 'handed-back',
      minutes: 2,
      sites: 'tide.example, then http://reef.example',
      tabs: 't1 tide.example',
      front: 'browser tab t1',
      text: 'what the window says',
    },
    wakes: true,
  });
});

test('it leaves out the words of a page on a denied site', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  ctx.desktop.front = {
    kind: 'browser',
    tab: 't1',
    page: 2,
    address: 'https://REEF.example/',
    title: 'Reef',
  };

  await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });

  const heard = await ctx.readHeard();

  expect(JSON.stringify(heard.at(-1))).not.toContain('what the window says');
});

test('it comes back although the computer no longer answers', async () => {
  const ctx = await setupTest();

  ctx.desktop.end();

  const handed = await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });
  const read = await ctx.user.act('computer.read', {});

  expect(handed.kind).toBe('done');
  expect(read).toMatchObject({ value: { hold: null } });
});

test('it refuses a page that does not hold the computer', async () => {
  const ctx = await setupTest();
  const other = await ctx.openPage();
  const handed = await ctx.user.act('computer.hand-back', { connectionID: other.connectionID });

  expect(handed).toMatchObject({ kind: 'refused', refusal: { kind: 'not-held' } });
});

test('it gives the computer back to an assistant that takes it', async () => {
  const ctx = await setupTest();
  const taken = await ctx.assistant.act('computer.take-back', {});
  const heard = await ctx.readHeard();

  expect(taken.kind).toBe('done');
  expect(heard.at(-1)).toMatchObject({ value: { how: 'taken-back' } });
  expect(ctx.page.news.at(-1)).toStrictEqual({ kind: 'control', holder: 'nobody' });
});

test('it refuses the assistant when nobody holds the computer', async () => {
  const ctx = await setupTest();

  await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });

  const taken = await ctx.assistant.act('computer.take-back', {});

  expect(taken).toMatchObject({ kind: 'refused', refusal: { kind: 'not-held' } });
});

test('it reads a tab that you opened while you held the computer', async () => {
  const ctx = await setupTest();

  const first = ctx.desktop.tabs.get('t1');

  invariant(first !== undefined, 'the page is open');

  ctx.desktop.tabs.set('t2', { ...first, tab: 't2', values: new Map() });

  await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't2' });

  expect(read).toMatchObject({ kind: 'done', value: { tabID: 't2' } });
});

test('it leaves out what the terminal shows, which holds what you typed', async () => {
  const ctx = await setupTest();

  ctx.desktop.front = { kind: 'terminal' };

  await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });

  const heard = await ctx.readHeard();

  expect(heard.at(-1)).toMatchObject({ value: { front: 'the terminal' } });
  expect(JSON.stringify(heard.at(-1))).not.toContain('what the window says');
});
