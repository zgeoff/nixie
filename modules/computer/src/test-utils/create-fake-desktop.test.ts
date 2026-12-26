import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { startComputerHost } from './start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  const version = [...new TextEncoder().encode('RFB 003.008\n')];

  return {
    ...host,
    version,

    // What a page says until it has asked for the whole picture of a screen of 1 by 1.
    askForPicture: new Uint8Array([...version, 1, 1, 3, 0, 0, 0, 0, 0, 0, 1, 0, 1]),
  };
}

test('it sends each open page the whole picture once, when that page asks for it', async () => {
  const ctx = await setupTest();

  ctx.desktop.screen = { width: 1, height: 1 };

  const older = await ctx.openPage();
  const newer = await ctx.openPage();

  older.receive(ctx.askForPicture);
  newer.receive(ctx.askForPicture);

  const init = [0, 1, 0, 1, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 0];
  const picture = [0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 10, 200, 30, 0];
  const whole = [...ctx.version, 1, 1, 0, 0, 0, 0, ...init, ...picture];

  await waitFor(() => {
    expect({ older: older.screen, newer: newer.screen }).toStrictEqual({
      older: whole,
      newer: whole,
    });
  });
});

test('it says nothing to a page while the test sends the bytes of the screen itself', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  page.receive(ctx.askForPicture);

  await waitForQuiet();

  expect(page.screen).toBeEmpty();
});
