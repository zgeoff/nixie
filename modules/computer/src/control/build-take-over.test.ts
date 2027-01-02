import { expect, test } from 'bun:test';
import { parseFrame, toGuestMessage } from '@heynixie/computer-wire';
import type { GuestReply, ToGuest } from '@heynixie/computer-wire';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildControl } from '../test-utils/build-control.ts';
import { denyHost } from '../test-utils/deny-host.ts';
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

test('it interrupts a stuck open once for two presses from a live page', async () => {
  const givenUp: ToGuest[] = [];

  const ctx = await setupTest({
    wrapStream: (stream) => ({
      ...stream,
      send: (bytes) => {
        const frame = parseFrame(bytes, toGuestMessage);

        if (frame.kind === 'message' && frame.message.kind === 'give-up') {
          givenUp.push(frame.message);
        }

        return stream.send(bytes);
      },
    }),
  });

  ctx.desktop.isEarlierGuest = true;

  const closed = await ctx.openPage();
  const page = await ctx.openPage();

  const act = Promise.withResolvers<null>();

  closed.close();

  ctx.desktop.reply = (ask) => (ask.kind === 'open' ? act.promise : null);

  const opened = ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await waitFor(() => {
    expect(ctx.desktop.asked).toHaveLength(1);
  });

  const refused = await ctx.user.act('computer.take-over', { connectionID: closed.connectionID });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'page-closed' } });
  expect(ctx.desktop.gaveUp).toHaveLength(0);

  const results = await Promise.all([
    opened,
    ctx.user.act('computer.take-over', { connectionID: page.connectionID }),
    ctx.user.act('computer.take-over', { connectionID: page.connectionID }),
  ]);

  act.resolve(null);

  expect(results[0]).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
  expect(results.slice(1).map((result) => result.kind)).toStrictEqual(['done', 'done']);
  expect(ctx.desktop.gaveUp).toHaveLength(1);
  expect(givenUp).toStrictEqual([{ kind: 'give-up', id: 1 }]);
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'take-over']);
});

test('it checks a redirect during a filtered reread before giving control to the viewer', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });
  const page = await ctx.openPage();

  const read = Promise.withResolvers<null>();

  ctx.desktop.web.set('https://tide.example/', {
    framed: [{ origin: 'https://reef.example', text: 'withheld' }],
  });

  ctx.desktop.reply = (ask) => (ask.kind === 'read' ? read.promise : null);

  const opening = ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await waitFor(() => {
    expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'read']);
  });

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  ctx.desktop.web.set('https://tide.example/', { address: 'https://reef.example/' });
  read.resolve(null);

  const result = await opening;
  const taken = await taking;

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
  expect(taken.kind).toBe('done');
  expect(ctx.desktop.tabs.size).toBe(0);

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual([
    'open',
    'read',
    'close',
    'take-over',
  ]);
});

test('it starts no further filtered read after take-over commits', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });
  const page = await ctx.openPage();

  const read = Promise.withResolvers<null>();

  ctx.desktop.web.set('https://tide.example/', {
    framed: [{ origin: 'https://reef.example', text: 'first' }],
  });

  ctx.desktop.reply = (ask) => (ask.kind === 'read' ? read.promise : null);

  const opening = ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await waitFor(() => {
    expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'read']);
  });

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  ctx.desktop.web.set('https://tide.example/', {
    framed: [{ origin: 'http://reef.example', text: 'second' }],
  });

  read.resolve(null);

  const [opened, taken] = await Promise.all([opening, taking]);

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
  expect(taken.kind).toBe('done');
  expect(ctx.desktop.asked.filter((ask) => ask.kind === 'read')).toHaveLength(1);
});

test('it refuses an open interrupted during staging and keeps the prior opening usable', async () => {
  const ctx = await setupTest();

  await ctx.open();

  const page = await ctx.openPage();

  const storing = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const writes: string[] = [];

  ctx.outside.at = async (moment, id) => {
    if (moment === 'put') {
      writes.push(id);
      storing.resolve();

      await finish.promise;
    }
  };

  const opening = ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await storing.promise;

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  finish.resolve();

  const opened = await opening;
  const taken = await taking;

  expect(writes).toHaveLength(1);

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't2' });
  const events = await ctx.readOpenedLog();

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
  expect(taken.kind).toBe('done');
  expect(events.filter((event) => event.envelope.kind === 'computer.opened')).toHaveLength(1);
  expect(read).toMatchObject({ kind: 'done', value: { tabID: 't2' } });
});

test('it remembers a live take-over committed before the claimed open begins', async () => {
  const claimed = Promise.withResolvers<void>();
  const start = Promise.withResolvers<void>();

  const ctx = await setupTest({
    beforeBrowserOpen: () => {
      claimed.resolve();

      return start.promise;
    },
  });

  const page = await ctx.openPage();

  const opening = ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await claimed.promise;

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  start.resolve();

  const [opened, taken] = await Promise.all([opening, taking]);

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
  expect(taken.kind).toBe('done');
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['take-over']);

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const next = await ctx.open();

  expect(next.tabID).toBe('t1');
});

test.each([
  { closes: true, result: 'done', asks: ['open'] },
  { closes: false, result: 'refused', asks: ['take-over'] },
])('it checks the viewer at commit during connection when closes is $closes', async (row) => {
  const connecting = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const viewer = { close: () => {}, isOpening: false };

  const ctx = await setupTest({
    beforeTakeOverCommit: () => {
      viewer.close();
    },
    wrapStream: (stream) => ({
      ...stream,
      send: async (bytes) => {
        const frame = parseFrame(bytes, toGuestMessage);

        if (viewer.isOpening && frame.kind === 'message' && frame.message.kind === 'hello') {
          connecting.resolve();

          await finish.promise;
        }

        await stream.send(bytes);
      },
    }),
  });

  const page = await ctx.openPage();

  viewer.close = row.closes ? page.close : () => {};
  viewer.isOpening = true;

  const opening = ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await connecting.promise;

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  if (row.closes) {
    finish.resolve();
  }

  const opened = await opening;
  const taken = await taking;

  expect(page.readIsClosed()).toBe(row.closes);
  expect(opened.kind).toBe(row.result);
  expect(taken.kind === 'done').toBe(!row.closes);
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual([...row.asks]);
});

test('it finishes closing a denied redirect before giving the viewer control', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });
  const page = await ctx.openPage();

  const close = Promise.withResolvers<null>();

  ctx.desktop.web.set('https://tide.example/', { address: 'https://reef.example/' });

  ctx.desktop.reply = (ask) => (ask.kind === 'close' ? close.promise : null);

  const opening = ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await waitFor(() => {
    expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'close']);
  });

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  expect(ctx.desktop.gaveUp).toHaveLength(0);
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'close']);

  close.resolve(null);

  const results = await Promise.all([opening, taking]);

  expect(results[0]).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
  expect(results[1].kind).toBe('done');
  expect(ctx.desktop.tabs.size).toBe(0);
});

test('it starts no new tab while the guest is acknowledging a take-over', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  const guest = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => (ask.kind === 'take-over' ? guest.promise : null);

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitFor(() => {
    expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['take-over']);
  });

  void ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await waitForQuiet();

  guest.resolve(null);

  const taken = await taking;

  await waitForQuiet();

  expect(taken.kind).toBe('done');
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['take-over']);
});

test('it waits for a command under way to end first', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  const act = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => (ask.kind === 'run' ? act.promise : null);

  const running = ctx.assistant.act('computer.run', { command: 'ls' });

  await waitFor(() => {
    expect(ctx.desktop.asked).toHaveLength(1);
  });

  const taken = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['run']);

  act.resolve(null);

  const results = await Promise.all([running, taken]);

  expect(results[1].kind).toBe('done');
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['run', 'take-over']);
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

  await ctx.open();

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
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'take-over']);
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
