import { expect, onTestFinished, test } from 'bun:test';
import { browser } from '@wringer/browser';
import { buildRunPaths, local, runIDSchema } from '@wringer/core';
import { waitFor } from '@zgeoff/testing';
import { chromium } from 'playwright-core';
import invariant from 'tiny-invariant';
import { addGoogleStandIn } from './add-google-stand-in.ts';
import { addPasskeyHolder } from './add-passkey-holder.ts';
import { addTabSetups } from './add-tab-setups.ts';

function setupTest() {
  const passkeyPage = `<button>Make and tap</button><p role="status"></p><script>
    document.querySelector('button').addEventListener('click', async () => {
      const challenge = new Uint8Array(32);
      const status = document.querySelector('p');

      try {
        const made = await navigator.credentials.create({ publicKey: {
          challenge,
          rp: { name: 'Greenhouse' },
          user: { id: new Uint8Array(16), name: 'gardener', displayName: 'Gardener' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        } });

        const tapped = await navigator.credentials.get({ publicKey: { challenge, userVerification: 'required' } });

        status.textContent = tapped.id === made.id ? 'Tapped the passkey' : 'Tapped another passkey';
      } catch (error) {
        status.textContent = error.name;
      }
    });
  </script>`;

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(passkeyPage, { headers: { 'content-type': 'text/html' } }),
  });

  const standIn = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      const url = new URL(request.url);

      return new Response(`<p>The stand-in was asked for ${url.pathname}${url.search}</p>`, {
        headers: { 'content-type': 'text/html' },
      });
    },
  });

  onTestFinished(() => standIn.stop(true));
  onTestFinished(() => server.stop(true));

  const chromePath = Bun.which('google-chrome') ?? Bun.which('chromium');

  invariant(chromePath !== null, 'the machine has Chrome or Chromium');

  return {
    chromePath,

    // Starts the page that the driver's commands act on, in the browser at the path.
    startPage: async (executablePath: string) => {
      const driver = addTabSetups(browser({ executablePath }), [
        addPasskeyHolder,
        addGoogleStandIn,
      ]);

      const configured = driver.configure({});

      invariant(configured.ok, 'the browser takes an empty target config');

      const runID = runIDSchema.parse('my0fdpw9-ikds');

      const page = await configured.prepared.startService('page', {
        target: 'local',
        access: 'read-write',
        endpoints: { googlePage: standIn.url.origin },
        run: {
          id: runID,
          paths: buildRunPaths('/var/empty', runID),
          childLog: () => ({ path: '/var/empty/child.log' }),
        },
        host: local(),
        exec: () => Promise.reject(new Error('the page runs no command')),
        signal: new AbortController().signal,
      });

      onTestFinished(() => page.stop());

      const call = (method: string, args: unknown): Promise<unknown> => {
        const run = page.methods[method];

        invariant(run !== undefined, 'the page has the method');

        return run(args, new AbortController().signal);
      };

      return {
        call,
        tap: async () => {
          // passkeys need a secure page, which plain HTTP is only on localhost
          await call('goto', { url: `http://localhost:${String(server.port)}/` });
          await call('click', { role: 'button', name: 'Make and tap' });
        },
      };
    },
  };
}

test('it makes a passkey and taps it, with nobody at the browser', async () => {
  const ctx = setupTest();

  const page = await ctx.startPage(ctx.chromePath);

  await page.tap();

  await waitFor(async () => {
    const shown = await page.call('snapshot', null);

    expect(shown).toMatchObject({ snapshot: expect.stringContaining('Tapped the passkey') });
  });
});

test('it makes a passkey and taps it in the new tab after a reset', async () => {
  const ctx = setupTest();

  const page = await ctx.startPage(ctx.chromePath);

  await page.call('reset', null);
  await page.tap();

  await waitFor(async () => {
    const shown = await page.call('snapshot', null);

    expect(shown).toMatchObject({ snapshot: expect.stringContaining('Tapped the passkey') });
  });
});

test('it sends a tab that leaves for the sign-in page of Google to the stand-in, with what was asked', async () => {
  const ctx = setupTest();

  const page = await ctx.startPage(ctx.chromePath);

  await page.call('goto', { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=pear' });

  const shown = await page.call('snapshot', null);

  expect(shown).toMatchObject({
    snapshot: expect.stringContaining('was asked for /o/oauth2/v2/auth?state=pear'),
  });
});

test('it opens no other page of Google', async () => {
  const ctx = setupTest();

  const page = await ctx.startPage(ctx.chromePath);

  await expect(page.call('goto', { url: 'https://console.google.com/' })).rejects.toThrow();
});

test('it leaves the browser library as it was after a start, and after a start that fails', async () => {
  const ctx = setupTest();

  await ctx.startPage(ctx.chromePath);

  const isWrappedAfterStart = Object.hasOwn(chromium, 'launch');
  const failing = ctx.startPage('/var/empty/no-browser');

  await expect(failing).rejects.toThrow();

  expect([isWrappedAfterStart, Object.hasOwn(chromium, 'launch')]).toStrictEqual([false, false]);
});
