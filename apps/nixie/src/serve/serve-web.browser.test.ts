import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLiveFeeds } from '@heynixie/http-surface';
import type { ConnectionSocket } from '@heynixie/http-surface';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openHostCommands } from '../host/open-host-commands.ts';
import { SCREEN_KIND } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { openBrowserPage } from '../test-utils/open-browser-page.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { writeWebClientBuild } from '../test-utils/write-web-client-build.ts';
import { serveWeb } from './serve-web.ts';

// Serves nixie with a Chrome tab signed in as a wall screen that is on.
async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-serve-web-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const io = { clock: systemClock, ids: systemIDs, log: throwHookFailure };

  const store = await writeInstalledStore(folder);

  const served = await serveStarting({
    ...io,
    listen: { hostname: '127.0.0.1', port: 0 },
    webDir: await writeWebClientBuild(folder),
    socketPath: readSocketPath(store.dataPath),
  });

  invariant(served.kind === 'serving', `it did not serve: ${JSON.stringify(served)}`);

  const listening = served.listening;

  registerTestCleanup(listening.stop);

  const started = await startInlineNixie({ ...store, homeZone: 'UTC' }, io);

  invariant(started.kind === 'started', `it did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  registerTestCleanup(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  registerTestCleanup(listening.endRequests);

  // The server's side of each connection that the screen opened, in order.
  const sockets: ConnectionSocket[] = [];
  const view = nixie.screens.view;

  const openView: typeof view.open = (value, socket) => {
    sockets.push(socket);

    return view.open(value, socket);
  };

  listening.attach({
    web: serveWeb(
      { ...nixie, screens: { ...nixie.screens, view: { ...view, open: openView } } },
      { clock: io.clock, log: nixie.log, live: createLiveFeeds(io) },
    ),
    health: nixie.health.status,
    commands: openHostCommands(nixie, () => Promise.reject(new Error('the test takes no backup'))),
  });

  const issueCode = async (): Promise<string> => {
    const issued = await nixie.hostCommands.act('devices.issue-operator-code', {
      sessionKind: SCREEN_KIND,
    });

    invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

    return issued.value.code;
  };

  const url = `http://localhost:${String(listening.port)}`;

  const page = await openBrowserPage(url, issueCode);

  // The page can leave a connection as the screen switches on, so this tells its closes from nixie's.
  await page.view.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `globalThis.connections = [];
      globalThis.WebSocket = class extends WebSocket {
        constructor(...given) {
          super(...given);
          this.noted = { isHeard: false, isLeft: false, code: null };
          connections.push(this.noted);
          this.addEventListener('message', () => { this.noted.isHeard = true; });
          this.addEventListener('close', (event) => { this.noted.code = event.code; });
        }
        close(...given) {
          this.noted.isLeft ||= this.noted.code === null;
          super.close(...given);
        }
      };`,
  });

  await page.view.navigate(`${url}/screen`);
  await page.waitForSelector('input[autocomplete=one-time-code]');

  const code = await issueCode();

  await page.enrol(code);
  await page.clickButton('Switch on screen');
  await page.waitForSelector('main[aria-label=Screen]');

  // Each connection that the page kept, by the code it closed with.
  const readCloseCodes = (): Promise<unknown> =>
    page.view.evaluate(
      'connections.filter((one) => one.isHeard && !one.isLeft).map((one) => one.code)',
    );

  await waitFor(async () => {
    const codes = await readCloseCodes();

    expect(codes).toStrictEqual([null]);
  });

  return {
    ...page,
    sockets,
    readCloseCodes,

    // Signs the screen out, as you do from another device.
    signScreenOut: async (): Promise<void> => {
      const listed = await nixie.you.act('devices.list', {});

      const screen =
        listed.kind === 'done'
          ? listed.value.find((device) => device.sessionKind === SCREEN_KIND)
          : undefined;

      invariant(screen !== undefined, 'the screen is on the list');

      const revoked = await nixie.you.act('devices.revoke', { sessionID: screen.sessionID });

      invariant(revoked.kind === 'done', `the revoke ended ${revoked.kind}`);
    },
  };
}

test('it connects a screen again after it fell behind, and ends the connection once the screen is signed out', async () => {
  const ctx = await setupTest();

  const current = ctx.sockets.at(-1);

  invariant(current !== undefined, 'the screen is connected');

  // No browser takes this much while the loop runs, so nixie cuts it off.
  const chunk = new Uint8Array(256 * 1024);

  const sent = Array.from({ length: 400 }, () => current.send(chunk));

  expect(sent).toContain(false);

  // A screen whose connection ended for good starts a new one after 5 s, so wait for less.
  await waitFor(
    async () => {
      const reopened = await ctx.readCloseCodes();

      expect(reopened).toStrictEqual([4408, null]);
    },
    { timeoutMs: 3000 },
  );

  await ctx.signScreenOut();
  await ctx.waitForSelector('input[autocomplete=one-time-code]');

  const codes = await ctx.readCloseCodes();

  expect(codes).toStrictEqual([4408, 4401]);
});
