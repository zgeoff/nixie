import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { USER, startComputerHost } from '../test-utils/start-computer-host.ts';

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
      seconds: 120,
      sites: 'tide.example, then http://reef.example',
      tabs: 't1 tide.example',
      front: 'browser tab t1',
      text: 'what the window says',
    },
    wakes: true,
  });
});

test.each(['a hand-back', 'a take-back'])(
  'it names no words of a denied site after %s',
  async (how) => {
    const ctx = await setupTest({
      computer: {
        isSiteDenied: (_wired, site) =>
          Promise.resolve(site.host === 'reef.example' && site.threadID === 'conversation'),
      },
    });

    ctx.desktop.front = {
      kind: 'browser',
      tab: 't1',
      page: 2,
      address: 'https://REEF.example/',
      title: 'Reef',
    };

    const end = {
      'a hand-back': () =>
        ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID }),
      'a take-back': () => ctx.assistant.act('computer.take-back', {}),
    }[how];

    await end?.();

    const heard = await ctx.readHeard();

    expect(heard.at(-1)?.value).toStrictEqual({
      ownerName: 'Marlow',
      how: expect.any(String),
      seconds: 0,
      hasRestarted: false,
      sites: 'tide.example, then a site that a rule denies',
      tabs: 't1 tide.example',
      front: 'browser tab t1',
    });
  },
);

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

test('it tells the assistant what the terminal shows', async () => {
  const ctx = await setupTest();

  ctx.desktop.front = { kind: 'terminal' };

  await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });

  const heard = await ctx.readHeard();

  expect(heard.at(-1)).toMatchObject({
    value: { front: 'the terminal', text: 'what the window says' },
  });
});

test('it lets the assistant act again once it took the computer back', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.take-back', {});

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  expect(opened.kind).toBe('done');
});

test('it keeps the words of the window only in the message that tells them', async () => {
  const ctx = await setupTest();

  await ctx.user.act('computer.hand-back', { connectionID: ctx.page.connectionID });

  const log = await ctx.readOpenedLog();

  const told = log.findLast((event) => event.envelope.kind === 'threads.delivered');

  invariant(told !== undefined, 'the assistant was told');

  const user = ctx.host.capability(USER, ['kernel.forget']);

  const traces = await forgetAndReadTraces(ctx, {
    words: 'what the window says',
    forget: () => user.act('kernel.forget', { subject: told.envelope.subject }),
  });

  expect(traces.after).toStrictEqual([]);
});
