import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { readOpenings } from '../state/read-openings.ts';
import { askAbout } from '../test-utils/ask-about.ts';
import { denyHost } from '../test-utils/deny-host.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { USER, startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  let isPaused = false;
  const disposed = Promise.withResolvers<string>();
  const commit = Promise.withResolvers<void>();

  const host = await startComputerHost({
    ...options,
    afterBrowserOpen: (actionID) => {
      if (!isPaused) {
        return Promise.resolve();
      }

      disposed.resolve(actionID);

      return commit.promise;
    },
  });

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });

  const open = () => host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });
  const readAsked = () => host.desktop.asked.map((ask) => ask.kind);

  const forgetConversation = () =>
    host.host
      .capability(USER, ['kernel.forget'])
      .act('kernel.forget', { subject: { type: 'threads.thread', id: 'conversation' } });

  const pauseAfterOpen = () => {
    isPaused = true;

    return { disposed: disposed.promise, commit: commit.resolve };
  };

  const advance = async (durationMs: number) => {
    host.clock.advance(durationMs);

    await waitForQuiet();
  };

  return { ...host, open, readAsked, forgetConversation, pauseAfterOpen, advance };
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

test('it keeps the new tab when the last viewer leaves before the opening commits', async () => {
  const ctx = await setupTest({ workers: 'running' });

  const gate = ctx.pauseAfterOpen();

  await ctx.assistant.act('computer.run', { command: 'ls' });

  await waitForQuiet();

  await ctx.advance(30 * 60_000 - 1000);

  const page = await ctx.openPage();

  await waitForQuiet();

  ctx.desktop.reply = (ask) => {
    if (ask.kind === 'end') {
      ctx.desktop.end();
    }

    return null;
  };

  const opening = ctx.open();

  await gate.disposed;

  page.close();

  await ctx.advance(1000);

  gate.commit();

  const opened = await opening;

  await waitForQuiet();

  const screenshot = await ctx.assistant.act('computer.screenshot', {});

  expect(opened).toMatchObject({ kind: 'done', value: { tabID: 't1' } });
  expect(screenshot).toMatchObject({ kind: 'done', value: { front: { tabID: 't1' } } });
  expect(ctx.readAsked()).toStrictEqual(['run', 'open', 'screen']);
});

test('it keeps the guest while a viewer connects and ends it after the viewer leaves', async () => {
  const connecting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let isConnecting = false;

  const ctx = await setupTest({
    workers: 'running',
    wrapStream: (stream) => ({
      ...stream,
      send: async (bytes) => {
        if (isConnecting) {
          connecting.resolve();

          await resume.promise;
        }

        await stream.send(bytes);
      },
    }),
  });

  await ctx.open();

  await waitForQuiet();

  await ctx.advance(30 * 60_000 - 1000);

  isConnecting = true;

  const opening = ctx.openPage();

  await connecting.promise;

  isConnecting = false;

  await ctx.advance(1000);

  const during = ctx.readAsked();

  resume.resolve();

  const page = await opening;

  page.close();

  await ctx.advance(60_000);

  expect([during, ctx.readAsked()]).toStrictEqual([['open'], ['open', 'end']]);
});

test('it keeps the desktop when both the action and thread are forgotten before the opening commits', async () => {
  const ctx = await setupTest({ workers: 'running' });

  const gate = ctx.pauseAfterOpen();

  await ctx.assistant.act('computer.run', { command: 'ls' });

  await waitForQuiet();

  const opening = ctx.open();

  const actionID = await gate.disposed;

  const removed = await ctx.host
    .capability(USER, ['kernel.forget'])
    .act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const thread = await ctx.forgetConversation();

  gate.commit();

  await opening;
  await waitForQuiet();

  await ctx.advance(60_000);

  expect([removed.kind, thread.kind]).toStrictEqual(['done', 'done']);
  expect(ctx.readAsked()).toStrictEqual(['run', 'open']);
});

test('it keeps the first tab when the last viewer leaves and the opening commits after idle expiry', async () => {
  const ctx = await setupTest({ workers: 'running' });

  const gate = ctx.pauseAfterOpen();

  const page = await ctx.openPage();

  ctx.desktop.fake.at = (moment) => {
    if (moment === 'sleep') {
      ctx.desktop.end();
    }

    return Promise.resolve();
  };

  const opening = ctx.open();

  await gate.disposed;

  page.close();

  await waitForQuiet();

  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  const blocking = ctx.read(ctx.computer.feature, async () => {
    reading.resolve();

    await release.promise;
  });

  await reading.promise;

  gate.commit();

  await waitForQuiet();

  await ctx.advance(181_000);

  release.resolve();

  await blocking;
  await opening;
  await waitForQuiet();

  const screenshot = await ctx.assistant.act('computer.screenshot', {});

  await ctx.advance(30 * 60_000);

  expect(screenshot).toMatchObject({
    kind: 'done',
    value: { isWatched: false, front: { tabID: 't1' } },
  });

  expect(ctx.readAsked()).toStrictEqual(['open', 'screen', 'end']);
  expect(ctx.desktop.connections.size).toBe(0);
});

test('it joins the guest after restart while the new opening waits to commit', async () => {
  const ctx = await setupTest({ workers: 'running', policy: denyHost('reef.example') });

  const gate = ctx.pauseAfterOpen();

  await ctx.assistant.act('computer.run', { command: 'ls' });

  await waitForQuiet();

  ctx.desktop.end();

  const next = await ctx.restartComputer();

  await waitForQuiet();

  next.clock.advance(59_000);

  const page = await next.openPage();

  const opening = next.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await gate.disposed;

  const denied = await next.elsewhere.act('computer.browser-open', {
    url: 'https://reef.example/',
  });

  page.close();
  next.clock.advance(1000);

  await waitForQuiet();

  const joined = ctx.desktop.connections.size;

  gate.commit();

  await opening;

  expect([denied.kind, joined]).toStrictEqual(['denied', 1]);
});

test('it keeps an act through disposal and releases a stalled one at the attempt limit', async () => {
  const stopping = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let shouldWait = false;

  const ctx = await setupTest({
    workers: 'running',
    wrapStream: (stream) => ({
      ...stream,
      stop: async () => {
        if (shouldWait) {
          shouldWait = false;

          stopping.resolve();

          await resume.promise;
        }

        return stream.stop();
      },
    }),
  });

  await ctx.open();

  await waitForQuiet();

  await ctx.advance(30 * 60_000 - 6000);

  shouldWait = true;

  const reading = ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  await stopping.promise;

  await ctx.advance(6000);

  const during = ctx.readAsked();

  await ctx.advance(54_000);
  await ctx.advance(6000);

  const after = ctx.readAsked();

  resume.resolve();

  await reading;

  expect([during, after]).toStrictEqual([
    ['open', 'read'],
    ['open', 'read', 'end'],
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
    value: {
      how: 'idle',
      seconds: 1800,
      front: 'browser tab t1',
    },
  });
});

test('it ends a take-over a minute after its page closed', async () => {
  const ctx = await setupTest();

  await ctx.open();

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
      value: expect.objectContaining({ how: 'closed', seconds: 60 }),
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

  await ctx.open();

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const next = await ctx.restartComputer();

  await next.runWorker('computer.stay-awake');

  const heard = await next.readHeard();
  const ran = await next.assistant.act('computer.run', { command: 'ls' });

  expect(heard.at(-1)).toMatchObject({ value: { how: 'lost' }, wakes: true });
  expect(ran.kind).toBe('done');
});

test('it can reuse an older opening past twenty forgotten actions, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const owner = ctx.host.capability(USER, ['kernel.forget']);

  const first = await ctx.open();

  if (first.kind !== 'done') {
    throw new Error(first.kind);
  }

  const recent = [];

  for (let count = 0; count < 20; count += 1) {
    const ran = await ctx.assistant.act('computer.run', { command: 'ls' });

    if (ran.kind !== 'done') {
      throw new Error(ran.kind);
    }

    recent.push(ran.actionID);
  }

  const candidates = await ctx.read(ctx.computer.feature, readOpenings);

  for (const id of recent) {
    const erased = await owner.act('kernel.forget', {
      subject: { type: 'kernel.action', id },
    });

    if (erased.kind !== 'done' || erased.value.erasedEvents === 0) {
      throw new Error('expected a forgotten opening action');
    }
  }

  await ctx.host.writePorts((wired) => ctx.computer.clearSite(wired, ['https://tide.example']));
  await ctx.runWorker('computer.clear-sites');

  const cleared = ctx.desktop.asked.at(-1);

  const live = await ctx.assistant.act('computer.screenshot', {});
  const next = await ctx.restartComputer({}, true);
  const rebuilt = await next.assistant.act('computer.screenshot', {});

  await next.host.capability(USER, ['kernel.forget']).act('kernel.forget', {
    subject: { type: 'kernel.action', id: first.actionID },
  });

  const last = await next.assistant.act('computer.screenshot', {});

  expect(candidates).toStrictEqual(recent.toReversed());
  expect(cleared).toStrictEqual({ kind: 'clear-sites', origins: ['https://tide.example'] });

  expect([live, rebuilt, last]).toMatchObject([
    { kind: 'done' },
    { kind: 'done' },
    {
      kind: 'sent',
      outcome: { kind: 'failed', reason: expect.stringContaining('no page is open') },
    },
  ]);
});

test('it keeps the desktop when just its opening action is forgotten', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open();

  if (opened.kind !== 'done') {
    throw new Error(opened.kind);
  }

  await ctx.runWorker('computer.stay-awake');

  const removed = await ctx.host
    .capability(USER, ['kernel.forget'])
    .act('kernel.forget', { subject: { type: 'kernel.action', id: opened.actionID } });

  await ctx.runWorker('computer.stay-awake');

  expect([removed.kind, ctx.readAsked(), ctx.desktop.connections.size]).toStrictEqual([
    'done',
    ['open'],
    1,
  ]);
});

test('it keeps the desktop once the conversation behind the last opening is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.runWorker('computer.stay-awake');
  await ctx.forgetConversation();
  await ctx.runWorker('computer.stay-awake');

  expect(ctx.readAsked()).toStrictEqual(['open']);
  expect(ctx.desktop.connections.size).toBe(1);
});

test('it keeps the desktop open when a conversation behind an earlier opening is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.elsewhere.act('computer.browser-open', { url: 'https://tide.example/' });
  await ctx.runWorker('computer.stay-awake');
  await ctx.forgetConversation();
  await ctx.runWorker('computer.stay-awake');

  expect(ctx.readAsked()).toStrictEqual(['open', 'open']);
  expect(ctx.desktop.connections.size).toBe(1);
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

test('it keeps the desktop open under a command that runs past the 30 minutes', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.runWorker('computer.stay-awake');

  ctx.clock.advance(28 * 60_000);

  const guest = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => (ask.kind === 'run' ? guest.promise : null);

  const running = ctx.assistant.act('computer.run', { command: 'make', timeoutSeconds: 300 });

  await waitFor(() => {
    expect(ctx.readAsked()).toContain('run');
  });

  ctx.clock.advance(3 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  guest.resolve(null);

  const ran = await running;

  expect(ran.kind).toBe('done');
  expect(ctx.readAsked()).toStrictEqual(['open', 'run']);
});

test('it starts no new guest for a use that came after it joined the one that ended', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.runWorker('computer.stay-awake');
  await ctx.assistant.act('computer.browser-read', { tabID: 't1' });
  await ctx.runWorker('computer.stay-awake');

  ctx.desktop.end();

  await waitForQuiet();

  await ctx.runWorker('computer.stay-awake');

  expect(ctx.desktop.connections.size).toBe(0);
});

test('it wakes no desktop for a use from before nixie started', async () => {
  const ctx = await setupTest();

  await ctx.open();

  ctx.desktop.end();

  const next = await ctx.restartComputer();

  await next.runWorker('computer.stay-awake');

  expect(ctx.desktop.hellos).toHaveLength(1);
});

test('it keeps the desktop open after a take-over that is its first use since nixie started', async () => {
  const ctx = await setupTest();

  await ctx.open();

  ctx.desktop.end();

  const next = await ctx.restartComputer();
  const page = await next.openPage();

  await next.user.act('computer.take-over', { connectionID: page.connectionID });
  await next.runWorker('computer.stay-awake');
  await next.user.act('computer.hand-back', { connectionID: page.connectionID });

  page.close();
  next.clock.advance(60_000);

  await next.runWorker('computer.stay-awake');

  expect(ctx.desktop.connections.size).toBe(1);
});

test.each([
  [
    'leaves out the words of a web page',
    {
      kind: 'browser',
      tab: 't1',
      page: 2,
      address: 'https://reef.example/',
      title: 'Reef',
    },
    { front: 'browser tab t1' },
  ],
  [
    'leaves out the words of a blank page',
    { kind: 'browser', tab: 't1', page: 2, address: 'about:blank', title: '' },
    { front: 'browser tab t1' },
  ],
  [
    'gives the words of the terminal',
    { kind: 'terminal' },
    { front: 'the terminal', text: expect.stringContaining('what the window says') },
  ],
] as const)('it %s in front when a take-over ends by itself', async (_does, front, words) => {
  const ctx = await setupTest();

  await ctx.open();

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  ctx.desktop.front = front;

  ctx.clock.advance(30 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readHeard();

  expect(heard.at(-1)).toStrictEqual({
    type: 'computer.handedBack',
    value: {
      ownerName: 'Marlow',
      how: 'idle',
      seconds: 1800,
      hasRestarted: false,
      sites: expect.stringContaining('tide.example'),
      tabs: expect.stringContaining('t1 tide.example'),
      ...words,
    },
    wakes: true,
  });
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
