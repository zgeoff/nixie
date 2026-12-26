import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  const version = new TextEncoder().encode('RFB 003.008\n');

  // The version, no security, and a screen of 32 bits a pixel with no name.
  const init = [0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 0];

  const greeting = new Uint8Array([...version, 1, 1, 0, 0, 0, 0, ...init]);
  const shake = new Uint8Array([...version, 1, 1]);
  const press = new Uint8Array([4, 1, 0, 0, 0, 0, 0, 97]);
  const lift = new Uint8Array([4, 0, 0, 0, 0, 0, 0, 97]);

  return { ...host, greeting, shake, press, lift };
}

test('it shows the page what the screen shows', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  ctx.desktop.pushScreen(ctx.greeting);

  await waitFor(() => {
    expect(page.screen).toStrictEqual([...ctx.greeting]);
  });
});

test('it shows the whole picture to a page that opens the live view again', async () => {
  const ctx = await setupTest();

  ctx.desktop.screen = { width: 1, height: 1, colour: [10, 200, 30] };

  const askForPicture = new Uint8Array([3, 0, 0, 0, 0, 0, 0, 1, 0, 1]);

  const picture = [0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 10, 200, 30, 0];

  const first = await ctx.openPage();

  first.close();

  const page = await ctx.openPage();

  page.receive(ctx.shake);
  page.receive(askForPicture);

  await waitFor(() => {
    expect(page.screen.slice(-picture.length)).toStrictEqual(picture);
  });
});

test('it lets the input of a page through only while that page holds the desktop', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.receive(ctx.shake);
  page.receive(ctx.press);

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.receive(ctx.press);

  await waitFor(() => {
    expect(ctx.desktop.typed.at(-1)).toStrictEqual(ctx.press);
  });

  expect(ctx.desktop.typed.filter((bytes) => bytes[0] === 4)).toHaveLength(1);
});

test('it lifts every key that the page still presses as the computer goes back', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.receive(ctx.shake);
  page.receive(ctx.press);

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  page.receive(ctx.press);

  expect(ctx.desktop.typed.slice(-2)).toStrictEqual([ctx.press, ctx.lift]);
});

test('it lifts every key that the page still presses as the page closes', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.receive(ctx.shake);
  page.receive(ctx.press);
  page.close();

  await waitFor(() => {
    expect(ctx.desktop.typed.at(-1)).toStrictEqual(ctx.lift);
  });
});

test('it tells the other pages that nobody holds the desktop once the page that held it closes', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const other = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  page.close();

  expect(other.news.slice(-2)).toStrictEqual([
    { kind: 'control', holder: 'elsewhere' },
    { kind: 'control', holder: 'nobody' },
  ]);
});

test('it closes a page that floods it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.receive(ctx.shake);
  page.receive(new Uint8Array([200]));

  expect(page.readIsClosed()).toBeTrue();
});

test('it gives the text copied on the desktop only to the page that holds it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const other = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  ctx.desktop.pushScreen(ctx.greeting);
  ctx.desktop.pushScreen(new Uint8Array([3, 0, 0, 0, 0, 0, 0, 4, ...Buffer.from('tide')]));

  // A bell, which every page gets, follows the text.
  ctx.desktop.pushScreen(new Uint8Array([2]));

  await waitFor(() => {
    expect([page.screen.at(-1), other.screen.at(-1)]).toStrictEqual([2, 2]);
  });

  expect(Buffer.from(page.screen).includes('tide')).toBeTrue();
  expect(other.screen).toStrictEqual([...ctx.greeting, 2]);
});

test('it closes the page when the bytes of the screen make no sense', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  ctx.desktop.pushScreen(ctx.greeting);
  ctx.desktop.pushScreen(new Uint8Array([250, 1, 2, 3]));

  await waitFor(() => {
    expect(page.readIsClosed()).toBeTrue();
  });

  expect(page.news.at(-1)).toStrictEqual({ kind: 'failed' });
  expect(page.screen).toStrictEqual([...ctx.greeting]);
});

test('it tells the page that the live view failed once the desktop is gone', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  ctx.desktop.end();

  await waitFor(() => {
    expect(page.readIsClosed()).toBeTrue();
  });

  expect(page.news.at(-1)).toStrictEqual({ kind: 'failed' });
});

test('it tells the page that the desktop moves to a new disk, and opens nothing', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage();

  first.close();

  ctx.desktop.reply = (ask) => (ask.kind === 'end' ? new Promise(() => {}) : null);

  const next = await ctx.restartComputer({ image: 'computer:2' });

  await next.runWorker('sandboxes.clean-up');

  void next.runWorker('sandboxes.carry-over.computer.desktop');

  await waitFor(() => {
    expect(ctx.desktop.asked.at(-1)?.kind).toBe('end');
  });

  const page = await next.openPage();

  expect(page.news).toStrictEqual([{ kind: 'moving' }]);
  expect(page.readIsClosed()).toBeTrue();
});

test('it closes a page that floods it while the desktop wakes', async () => {
  const ctx = await setupTest();
  const watched = await ctx.user.act('computer.watch', {});

  invariant(watched.kind === 'done', 'the live view opens');

  const closes: string[] = [];

  const handlers = ctx.computer.watch.open(watched.value, {
    sessionID: 'laptop',
    send: () => true,
    readWaitingBytes: () => 0,
    close: () => {
      closes.push('closed');
    },
  });

  handlers.receive(new Uint8Array(64 * 1024 + 1));
  handlers.closed();

  expect(closes).toStrictEqual(['closed']);
});

test('it lets the desktop go when the page closes while it wakes', async () => {
  const ctx = await setupTest();
  const watched = await ctx.user.act('computer.watch', {});

  invariant(watched.kind === 'done', 'the live view opens');

  const news: unknown[] = [];

  const handlers = ctx.computer.watch.open(watched.value, {
    sessionID: 'laptop',
    send: (data) => news.push(data) > 0,
    readWaitingBytes: () => 0,
    close: () => {},
  });

  handlers.closed();

  await waitForQuiet();

  expect(news).toBeEmpty();
  expect(ctx.desktop.connections.size).toBe(0);
});

test('it opens nothing for a connection that the operation never named', async () => {
  const ctx = await setupTest();

  const news: string[] = [];

  ctx.computer.watch.open(
    { connectionID: 'made-up', actionID: 'made-up' },
    {
      sessionID: 'laptop',
      send: (data) => news.push(String(data)) > 0,
      readWaitingBytes: () => 0,
      close: () => {},
    },
  );

  await waitFor(() => {
    expect(news).toStrictEqual(['{"kind":"failed"}']);
  });

  expect(ctx.desktop.hellos).toBeEmpty();
});
