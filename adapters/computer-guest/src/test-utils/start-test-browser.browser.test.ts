import { expect, onTestFinished, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { waitFor } from '@zgeoff/testing';
import { startTestBrowser } from './start-test-browser.ts';

async function setupTest() {
  const browser = await startTestBrowser({ pages: { '/': '<p>Pottery</p>' } });

  const profile = browser.profile;
  const ports = [browser.proxy.port, browser.site.port, browser.site.plainPort];

  const state = new WeakRef(browser.state);

  let profileAtClose = false;

  browser.state.context.once('close', () => {
    profileAtClose = existsSync(profile);
  });

  onTestFinished(async () => {
    const listeners = await Promise.all(
      ports.map(
        (port) =>
          new Promise<boolean>((resolve) => {
            const socket = connect({ host: '127.0.0.1', port });

            socket.once('error', () => resolve(true));

            socket.once('connect', () => {
              socket.destroy();

              resolve(false);
            });
          }),
      ),
    );

    expect({ profileAtClose, profile: existsSync(profile), listeners }).toStrictEqual({
      profileAtClose: true,
      profile: false,
      listeners: [true, true, true],
    });

    await waitFor(() => {
      Bun.gc(true);

      expect(state.deref()).toBeUndefined();
    });
  });

  return browser;
}

test('it closes the browser, removes its files and releases its state after a test', async () => {
  const ctx = await setupTest();

  await ctx.open('/');
});

test('it releases the browser before removing its files when setup fails', async () => {
  const failed = new Error('The next setup step failed.');

  const failSetup = async () => {
    const ctx = await setupTest();

    await ctx.open('/');

    throw failed;
  };

  await expect(failSetup()).rejects.toBe(failed);
});
