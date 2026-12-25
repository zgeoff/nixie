import { expect, onTestFinished, test } from 'bun:test';
import { browser } from '@wringer/browser';
import { buildRunPaths, local, runIDSchema } from '@wringer/core';
import { waitFor } from '@zgeoff/testing';
import { chromium } from 'playwright-core';
import invariant from 'tiny-invariant';
import { addStandInPush } from './add-stand-in-push.ts';

function setupTest() {
  const pushPage = `<button>Register</button><p role="status"></p><script>
    const show = async () => {
      const ready = await navigator.serviceWorker.ready;
      const held = await ready.pushManager.getSubscription();
      document.querySelector('p').textContent = held === null
        ? 'Holds nothing'
        : 'Holds ' + new URL(held.endpoint).origin + ', ' + Notification.permission;
    };

    navigator.serviceWorker.register('/worker.js').then(show);

    document.querySelector('button').addEventListener('click', async () => {
      await Notification.requestPermission();
      const ready = await navigator.serviceWorker.ready;
      await ready.pushManager.subscribe({ applicationServerKey: new Uint8Array(65) });
      await show();
    });
  </script>`;

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/worker.js'
        ? new Response('', { headers: { 'content-type': 'text/javascript' } })
        : new Response(pushPage, { headers: { 'content-type': 'text/html' } }),
  });

  onTestFinished(() => server.stop(true));

  const chromePath = Bun.which('google-chrome') ?? Bun.which('chromium');

  invariant(chromePath !== null, 'the machine has Chrome or Chromium');

  return {
    url: `http://localhost:${String(server.port)}/`,

    // Starts the page that the driver's commands act on.
    startPage: async () => {
      const configured = addStandInPush(browser({ executablePath: chromePath })).configure({});

      invariant(configured.ok, 'the browser takes an empty target config');

      const runID = runIDSchema.parse('my0fdpw9-ikds');

      const page = await configured.prepared.startService('page', {
        target: 'local',
        access: 'read-write',
        endpoints: {},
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

      return (method: string, args: unknown): Promise<unknown> => {
        const run = page.methods[method];

        invariant(run !== undefined, 'the page has the method');

        return run(args, new AbortController().signal);
      };
    },
  };
}

test('it registers a page with no push service, and keeps that over a reload', async () => {
  const ctx = setupTest();

  const call = await ctx.startPage();

  await call('goto', { url: ctx.url });

  await waitFor(async () => {
    const shown = await call('snapshot', null);

    expect(shown).toMatchObject({ snapshot: expect.stringContaining('Holds nothing') });
  });

  await call('click', { role: 'button', name: 'Register' });

  await waitFor(async () => {
    const shown = await call('snapshot', null);

    expect(shown).toMatchObject({
      snapshot: expect.stringContaining('Holds https://push.verify.test, granted'),
    });
  });

  await call('goto', { url: ctx.url });

  await waitFor(async () => {
    const shown = await call('snapshot', null);

    expect(shown).toMatchObject({
      snapshot: expect.stringContaining('Holds https://push.verify.test, granted'),
    });
  });
});

test('it leaves the browser library as it was after a start', async () => {
  const ctx = setupTest();

  await ctx.startPage();

  expect(Object.hasOwn(chromium, 'launch')).toBe(false);
});
