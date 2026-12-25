import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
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
