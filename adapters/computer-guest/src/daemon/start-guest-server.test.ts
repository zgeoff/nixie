import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GuestAsk } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { connectTestClient } from '../test-utils/connect-test-client.ts';
import { createStubDesk } from '../test-utils/create-stub-desk.ts';
import type { AnswerQuestion } from '../test-utils/create-wire-client.ts';
import { startGuestServer } from './start-guest-server.ts';
import type { DeskStart } from './types.ts';

interface SetupOptions {
  readonly idleMs?: number;
  readonly clock?: Clock;
  readonly closeBrowser?: () => Promise<void>;
  readonly stopDesktop?: () => Promise<void>;
  readonly takeIsNewDisk?: () => Promise<boolean>;
}

async function setupTest(options: SetupOptions = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'guest-server-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'guest.sock');
  const desk = createStubDesk();
  const starts: DeskStart[] = [];
  const ended: string[] = [];
  const disk = { isNew: true };
  const memory = { kills: 3 };

  const server = await startGuestServer({
    socketPath,
    guestID: 'guest-one',
    idleMs: options.idleMs ?? 60_000,
    clock: options.clock ?? systemClock,
    log: () => {},
    takeIsNewDisk: () => {
      const wasNew = disk.isNew;

      disk.isNew = false;

      return options.takeIsNewDisk?.() ?? Promise.resolve(wasNew);
    },
    readMemoryKills: () => Promise.resolve(memory.kills),
    openDesk: (start) => {
      starts.push(start);

      return {
        ...desk,
        stop: async () => {
          await desk.stop();
          await options.closeBrowser?.();
        },
      };
    },
    stopDesktop: () => {
      desk.calls.push('desktop stopping');

      return options.stopDesktop?.() ?? Promise.resolve();
    },
    onEnded: () => {
      ended.push('ended');
    },
  });

  onTestFinished(server.stop);

  return {
    desk,
    ended,
    memory,
    starts,
    run: { kind: 'run', command: 'true', timeLimitMs: 1000, maxOutputBytes: 10 } satisfies GuestAsk,
    connect: (answer?: AnswerQuestion) => connectTestClient(socketPath, answer),
  };
}

test('it says that the disk is new in its first answer alone', async () => {
  const ctx = await setupTest();
  const first = await ctx.connect().greet();
  const second = await ctx.connect().greet();

  expect([first, second]).toStrictEqual([
    {
      kind: 'ready',
      guest: 'guest-one',
      isNewDisk: true,
      checksDownloads: true,
      readsReceipts: true,
      interruptsOpen: true,
    },
    {
      kind: 'ready',
      guest: 'guest-one',
      isNewDisk: false,
      checksDownloads: true,
      readsReceipts: true,
      interruptsOpen: true,
    },
  ]);
});

test('it closes a connection that asks before its hello', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  client.startAsk(ctx.run);

  await waitFor(() => {
    expect(client.isClosed()).toBeTrue();
  });

  expect(ctx.desk.calls).toStrictEqual([]);
});

test('it works on one ask at a time over every connection', async () => {
  const ctx = await setupTest();

  const first = ctx.connect();
  const second = ctx.connect();

  await first.greet();
  await second.greet();

  const running = first.startAsk(ctx.run);

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['run']);
  });

  const waiting = second.startAsk({ kind: 'close', tab: 't1' });

  // the second connection's own hello is answered while its ask waits
  await ctx.connect().greet();

  expect(ctx.desk.calls).toStrictEqual(['run']);

  ctx.desk.release();

  const replies = await Promise.all([first.readReply(running), second.readReply(waiting)]);

  expect(replies).toStrictEqual([{ kind: 'done' }, { kind: 'done' }]);
});

test('it says so when the kernel stopped a process for memory during an ask, and not after', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  const running = client.startAsk(ctx.run);

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['run']);
  });

  ctx.memory.kills += 1;

  ctx.desk.release();

  const stopped = await client.readReply(running);
  const next = await client.ask({ kind: 'close', tab: 't1' });

  expect([stopped, next]).toStrictEqual([
    { kind: 'stopped', reason: 'out-of-memory', mayHaveActed: true, front: null },
    { kind: 'done' },
  ]);
});

test('it stops an ask that is given up, and never runs one that was still waiting', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  const running = client.startAsk(ctx.run);

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['run']);
  });

  const waiting = client.startAsk({ kind: 'close', tab: 't1' });

  client.send({ kind: 'give-up', id: waiting });
  client.send({ kind: 'give-up', id: running });

  const reply = await client.ask({ kind: 'screen' });

  expect({ reply, calls: ctx.desk.calls, messages: client.messages.length }).toStrictEqual({
    reply: { kind: 'done' },
    calls: ['run', 'screen'],
    messages: 2,
  });
});

test('it ends 10 seconds after an ask was given up that does not stop', async () => {
  const clock = createFakeClock();

  const ctx = await setupTest({ clock });

  const client = ctx.connect();

  await client.greet();

  const stuck = client.startAsk({ kind: 'save-page', tab: 't1', page: 1 });

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['save-page']);
  });

  client.send({ kind: 'give-up', id: stuck });

  await waitFor(() => {
    expect(clock.countPending()).toBe(1);
  });

  clock.advance(9999);

  // the server answers this hello, so it still serves
  await ctx.connect().greet();

  const before = [...ctx.ended];

  clock.advance(1);

  await waitFor(() => {
    expect(client.isClosed()).toBeTrue();
  });

  expect({ before, calls: ctx.desk.calls, ended: ctx.ended }).toStrictEqual({
    before: [],
    calls: ['save-page', 'stopped', 'desktop stopping'],
    ended: ['ended'],
  });
});

test('it goes on when an ask stops within 10 seconds of being given up', async () => {
  const clock = createFakeClock();

  const ctx = await setupTest({ clock });

  const client = ctx.connect();

  await client.greet();

  const slow = client.startAsk({ kind: 'save-page', tab: 't1', page: 1 });

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['save-page']);
  });

  client.send({ kind: 'give-up', id: slow });

  await waitFor(() => {
    expect(clock.countPending()).toBe(1);
  });

  ctx.desk.release();

  await waitFor(() => {
    expect(clock.countPending()).toBe(0);
  });

  const reply = await client.ask({ kind: 'screen' });

  expect(reply).toStrictEqual({ kind: 'done' });
});

test('it stops the desktop when the browser does not close within 5 seconds', async () => {
  const clock = createFakeClock();

  const ctx = await setupTest({ clock, closeBrowser: () => new Promise(() => {}) });

  const client = ctx.connect();

  await client.greet();

  const ending = client.startAsk({ kind: 'end' });

  await waitFor(() => {
    expect(clock.countPending()).toBe(1);
  });

  clock.advance(5000);

  const reply = await client.readReply(ending);

  expect(ctx.desk.calls).toStrictEqual(['end', 'stopped', 'desktop stopping']);
  expect(reply).toMatchObject({ kind: 'stopped', reason: 'failed' });
});

test('it closes a connection whose hello it cannot answer', async () => {
  const ctx = await setupTest({
    takeIsNewDisk: () => Promise.reject(new Error('no space is left')),
  });

  const client = ctx.connect();

  client.send({ kind: 'hello', nixie: 'nixie-one', timeZone: 'UTC', locale: null, firstTab: 1 });

  await waitFor(() => {
    expect(client.isClosed()).toBeTrue();
  });

  expect(client.messages).toStrictEqual([]);
});

test('it gives up the asks of a connection that closes, and goes on for the others', async () => {
  const ctx = await setupTest();

  const leaving = ctx.connect();
  const staying = ctx.connect();

  await leaving.greet();
  await staying.greet();

  leaving.startAsk(ctx.run);

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['run']);
  });

  leaving.close();

  const reply = await staying.ask({ kind: 'screen' });

  expect(reply).toStrictEqual({ kind: 'done' });
});

test('it asks nixie to open a fill over the connection that asked for it', async () => {
  const ctx = await setupTest();

  const asking = ctx.connect((question) =>
    question.kind === 'open-fill'
      ? { kind: 'open-fill', values: [{ control: 'E4', value: 'marlow' }] }
      : null,
  );

  await asking.greet();
  await ctx.connect().greet();

  const reply = await asking.ask({ kind: 'read', tab: 't1', withPicture: false });

  expect(reply).toStrictEqual({ kind: 'file', base64: '[{"control":"E4","value":"marlow"}]' });
});

test('it opens nothing when the connection closes before the answer', async () => {
  const ctx = await setupTest();

  const asking = ctx.connect();

  await asking.greet();

  asking.startAsk({ kind: 'read', tab: 't1', withPicture: false });

  await waitFor(() => {
    expect(asking.messages.at(-1)).toMatchObject({ kind: 'question' });
  });

  asking.close();

  // the next ask runs only once the first has ended
  const next = ctx.connect();

  await next.greet();

  const reply = await next.ask({ kind: 'screen' });

  expect(reply).toStrictEqual({ kind: 'done' });
});

test('it refuses a request with nobody connected to check it', async () => {
  const ctx = await setupTest();

  const client = ctx.connect(() => ({ kind: 'check-request', refusal: null }));

  await client.greet();

  const [start] = ctx.starts;
  const request = { url: 'https://shop.example/', text: '' };

  const connected = await start?.checkRequest(request);

  client.close();

  await waitFor(async () => {
    const refusal = await start?.checkRequest(request);

    expect(refusal).toBe('nixie is not connected to check the request');
  });

  expect(connected).toBeNull();
});

test('it tells every connection what became of a fill', async () => {
  const ctx = await setupTest();

  const first = ctx.connect();
  const second = ctx.connect();

  await first.greet();
  await second.greet();

  ctx.starts[0]?.sendNews({ tab: 't1', page: 2, news: 'left' });

  await waitFor(() => {
    expect([first.messages.at(-1), second.messages.at(-1)]).toStrictEqual([
      { kind: 'fill-news', tab: 't1', page: 2, news: 'left' },
      { kind: 'fill-news', tab: 't1', page: 2, news: 'left' },
    ]);
  });
});

test('it carries the screen while an ask runs, and says when the screen ends', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  client.startAsk(ctx.run);
  client.send({ kind: 'watch' });
  client.sendScreen(new Uint8Array([1, 2, 3]));

  await waitFor(() => {
    expect(ctx.desk.typed).toStrictEqual([new Uint8Array([1, 2, 3])]);
  });

  ctx.desk.screens[0]?.onData(new Uint8Array([9, 8]));
  ctx.desk.screens[0]?.onClose();

  await waitFor(() => {
    expect(client.messages.at(-1)).toStrictEqual({ kind: 'watch-ended' });
  });

  expect(client.screen).toStrictEqual([new Uint8Array([9, 8])]);
});

test('it releases what a watcher held pressed at a hand-back, and keeps the watch', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  client.send({ kind: 'watch' });

  await waitFor(() => {
    expect(ctx.desk.screens).toHaveLength(1);
  });

  await client.ask({ kind: 'hand-back' });

  expect(ctx.desk.calls).toStrictEqual(['hand-back', 'screen flushed']);
});

test('it ends for a hello of another nixie, and gives that hello no answer', async () => {
  const ctx = await setupTest();

  await ctx.connect().greet('nixie-one');

  const other = ctx.connect();

  other.send({ kind: 'hello', nixie: 'nixie-two', timeZone: 'UTC', locale: null, firstTab: 1 });

  await waitFor(() => {
    expect(ctx.ended).toStrictEqual(['ended']);
  });

  expect({ calls: ctx.desk.calls, heard: other.messages }).toStrictEqual({
    calls: ['stopped', 'desktop stopping'],
    heard: [],
  });
});

test('it ends in order once nixie asks it to', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  const reply = await client.ask({ kind: 'end' });

  await waitFor(() => {
    expect(ctx.ended).toStrictEqual(['ended']);
  });

  expect(reply).toStrictEqual({ kind: 'done' });
});

test('it answers the ask to end only once the browser and the desktop have stopped', async () => {
  const stopped = Promise.withResolvers<void>();

  const ctx = await setupTest({ stopDesktop: () => stopped.promise });

  const client = ctx.connect();

  await client.greet();

  const ending = client.startAsk({ kind: 'end' });

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['end', 'stopped', 'desktop stopping']);
  });

  const heard = client.messages.map((message) => message.kind);

  stopped.resolve();

  const reply = await client.readReply(ending);

  expect({ heard, reply }).toStrictEqual({ heard: ['ready'], reply: { kind: 'done' } });
});

test('it runs no ask that waits behind the end, and says that it did not act', async () => {
  const ctx = await setupTest();

  const ending = ctx.connect();
  const acting = ctx.connect();

  await ending.greet();
  await acting.greet();

  acting.startAsk(ctx.run);

  await waitFor(() => {
    expect(ctx.desk.calls).toStrictEqual(['run']);
  });

  const last = ending.startAsk({ kind: 'end' });

  // the server hears the ask after the end, which it answers with a hello of its own
  await ctx.connect().greet();

  const behind = acting.startAsk({ kind: 'close', tab: 't1' });

  await ctx.connect().greet();

  ctx.desk.release();

  const replies = await Promise.all([ending.readReply(last), acting.readReply(behind)]);

  expect(ctx.desk.calls).toStrictEqual(['run', 'end', 'stopped', 'desktop stopping']);

  expect(replies).toMatchObject([
    { kind: 'done' },
    { kind: 'stopped', reason: 'failed', mayHaveActed: false },
  ]);
});

test('it says that the end failed when the desktop did not stop', async () => {
  const ctx = await setupTest({
    stopDesktop: () => Promise.reject(new Error('a process stayed')),
  });

  const client = ctx.connect();

  await client.greet();

  const reply = await client.ask({ kind: 'end' });

  await waitFor(() => {
    expect(ctx.ended).toStrictEqual(['ended']);
  });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'failed' });
});

test('it opens the desk with the first hello alone', async () => {
  const ctx = await setupTest();

  await ctx.connect().greet('nixie-one', 7);
  await ctx.connect().greet('nixie-one', 12);

  expect(ctx.starts.map((start) => start.hello.firstTab)).toStrictEqual([7]);
});

test('it carries the screen of the connection that takes over and hands back', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  client.send({ kind: 'watch' });

  const taken = client.startAsk({ kind: 'take-over', isGoingOn: false });

  client.sendScreen(new Uint8Array([4, 1]));

  await client.readReply(taken);

  ctx.desk.screens[0]?.onData(new Uint8Array([9]));

  await client.ask({ kind: 'hand-back' });

  ctx.desk.screens[0]?.onData(new Uint8Array([8]));

  await waitFor(() => {
    expect({ seen: client.screen, typed: ctx.desk.typed }).toStrictEqual({
      seen: [new Uint8Array([9]), new Uint8Array([8])],
      typed: [new Uint8Array([4, 1])],
    });
  });

  expect(ctx.desk.calls).toStrictEqual(['take-over', 'hand-back', 'screen flushed']);
});

test('it ends once nobody has been connected for its wait', async () => {
  const ctx = await setupTest({ idleMs: 200 });

  const client = ctx.connect();

  await client.greet();

  client.close();

  await waitFor(() => {
    expect(ctx.ended).toStrictEqual(['ended']);
  });

  expect(ctx.desk.calls).toStrictEqual(['stopped', 'desktop stopping']);
});

test('it keeps request checks on the regular connection and closes the preview when that connection ends', async () => {
  const ctx = await setupTest();

  const client = ctx.connect(() => ({ kind: 'check-request', refusal: null }));

  await client.greet();

  const preview = ctx.connect(() => ({ kind: 'check-request', refusal: 'wrong connection' }));

  preview.send({
    kind: 'hello',
    nixie: 'nixie-one',
    timeZone: 'UTC',
    locale: null,
    firstTab: 1,
    previewGuest: 'guest-one',
  });

  preview.send({ kind: 'watch' });

  await waitFor(() => {
    expect(ctx.desk.screens).toHaveLength(1);
  });

  const decision = await ctx.starts[0]?.checkRequest({ url: 'https://shop.example/', text: '' });

  client.close();

  await waitFor(() => {
    expect(preview.isClosed()).toBeTrue();
  });

  expect({ decision, messages: preview.messages.map((message) => message.kind) }).toStrictEqual({
    decision: null,
    messages: ['ready'],
  });
});

test('it opens no desktop for a preview that arrives before a regular connection', async () => {
  const ctx = await setupTest();

  const preview = ctx.connect();

  preview.send({
    kind: 'hello',
    nixie: 'nixie-one',
    timeZone: 'UTC',
    locale: null,
    firstTab: 1,
    previewGuest: 'guest-one',
  });

  await waitFor(() => {
    expect(preview.isClosed()).toBeTrue();
  });

  expect(ctx.starts).toHaveLength(0);
});

test('it leaves a newer guest running when a preview for an older one arrives', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  const preview = ctx.connect();

  preview.send({
    kind: 'hello',
    nixie: 'previous',
    timeZone: 'UTC',
    locale: null,
    firstTab: 1,
    previewGuest: 'guest-previous',
  });

  await waitFor(() => {
    expect(preview.isClosed()).toBeTrue();
  });

  expect([client.isClosed(), ctx.ended, preview.messages]).toStrictEqual([false, [], []]);
});

test('it accepts no command from a preview', async () => {
  const ctx = await setupTest();

  const client = ctx.connect();

  await client.greet();

  const preview = ctx.connect();

  preview.send({
    kind: 'hello',
    nixie: 'nixie-one',
    timeZone: 'UTC',
    locale: null,
    firstTab: 1,
    previewGuest: 'guest-one',
  });

  preview.startAsk(ctx.run);

  await waitFor(() => {
    expect(preview.isClosed()).toBeTrue();
  });

  expect(ctx.desk.calls).toStrictEqual([]);
});
