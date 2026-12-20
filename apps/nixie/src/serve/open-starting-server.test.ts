import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { makePreviewRelay } from '../loop/make-preview-relay.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { openStartingServer } from './open-starting-server.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-starting-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = openStartingServer(
    { port: 0 },
    { clock: systemClock, print: () => {}, previews: makePreviewRelay() },
  );

  invariant(opened.kind === 'open', 'the server did not open');
  onTestFinished(() => opened.server.stop());

  return {
    attach: opened.attach,

    // Starts nixie on an installed store, as a start does once every service is ready.
    startHost: async () => {
      const installed = await writeInstalledStore(folder);

      const started = await startNixieHost(
        { ...installed, zone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          onCommitHookError: (error) => {
            throw error;
          },
        },
      );

      invariant(started.kind === 'started', 'the host did not start');
      onTestFinished(() => started.nixie.stop());

      return started.nixie;
    },
    read: async (path: string) => {
      const response = await fetch(`${opened.server.url}${path}`, { method: 'GET' });

      return { status: response.status, body: await response.text() };
    },
  };
}

test('it answers readiness and the API as unready, with 503, and liveness as ready, until the host joins', async () => {
  const ctx = setupTest();

  const answers = await Promise.all(
    ['/health/ready', '/rpc/kernel/activity', '/health/live'].map((path) => ctx.read(path)),
  );

  expect(answers).toStrictEqual([
    { status: 503, body: '{"status":"unready"}' },
    { status: 503, body: '{"status":"unready"}' },
    { status: 200, body: '{"status":"ready"}' },
  ]);
});

test('it answers readiness as ready once the host joins', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const health = await ctx.read('/health/ready');

  expect(health).toStrictEqual({ status: 200, body: '{"status":"ready"}' });
});
