import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { askProxy } from '@heynixie/network/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { buildVisitFeature, createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import type { NetworkSettings } from './pick-network-settings.ts';
import { systemIDs } from './system-ids.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

interface LaneDeps {
  readonly networkSettings: NetworkSettings;
  readonly mountedSecrets: Set<string>;
}

function setupTest() {
  const sourceFolder = join(import.meta.dir, '..');

  return {
    // Starts nixie with a feature whose sandbox is on the public web, and returns what the sandbox's
    // proxy answers when a guest asks for the URL.
    startLane: async (deps: LaneDeps) => {
      const folder = mkdtempSync(join(tmpdir(), 'nixie-lane-'));

      onTestFinished(() => {
        rmSync(folder, { recursive: true, force: true });
      });

      const store = await writeInstalledStore(folder);

      const fake = createFakeRuntime();

      const lane = sandboxes.disposable({
        name: 'lane',
        image: 'lane:1',
        limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 },
        network: 'public',
      });

      const started = await startTestNixie({
        config: { ...store, homeZone: 'UTC' },
        add: () => ({ features: [buildVisitFeature({ lane })], rows: { 'kinds.visit': ['you'] } }),
        deps: {
          ...deps,
          clock: systemClock,
          ids: systemIDs,
          log: throwHookFailure,
          code: { runtime: fake.runtime, image: 'code:1' },
        },
      });

      invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);
      onTestFinished(() => started.nixie.stop({ graceMs: 0 }));

      const visited = await started.nixie.you.actByName('kinds.visit', {});

      invariant(visited.kind === 'done', visited.kind);

      const box = await lane.open({ action: visited.actionID });

      const [forward] = fake.held.get(box.sandboxID)?.forwards ?? [];

      return (url: string) => askProxy(forward?.hostPort ?? 0, `GET ${url} HTTP/1.1\r\n\r\n`);
    },

    // Each file outside the tests that imports the timers package.
    readTimerImporters: async () => {
      const importers: string[] = [];

      for await (const path of new Bun.Glob('**/*.ts').scan({ cwd: sourceFolder })) {
        const isTest = path.endsWith('.test.ts') || path.split('/').includes('test-utils');

        const text = await Bun.file(join(sourceFolder, path)).text();

        if (!isTest && text.includes("from '@heynixie/timers'")) {
          importers.push(path);
        }
      }

      return importers;
    },
  };
}

test('it keeps the timers package out of every app file but the one that turns the service on', async () => {
  const ctx = setupTest();

  const importers = await ctx.readTimerImporters();

  expect(importers).toStrictEqual(['start/build-nixie-services.ts']);
});

test('it keeps a public sandbox from the denied ranges, from this machine and from sending a mounted secret', async () => {
  const ctx = setupTest();

  const ask = await ctx.startLane({
    networkSettings: {
      hostAddresses: ['93.184.218.34'],
      deniedRanges: ['93.184.216.0/24'],
      localOrigins: [`http://127.0.0.1`],
    },
    mountedSecrets: new Set(['marrowfat-kept-7']),
  });

  const replies = [
    await ask('http://93.184.216.34/'),
    await ask('http://93.184.218.34/'),
    await ask('http://127.0.0.1/'),
    await ask('http://93.184.217.34/?q=marrowfat-kept-7'),
  ];

  expect(replies).toStrictEqual([
    expect.stringMatching(/^HTTP\/1\.1 403 .*93\.184\.216\.34, which is in a denied range$/su),
    expect.stringMatching(/^HTTP\/1\.1 403 .*93\.184\.218\.34, which is not a public address$/su),
    expect.stringMatching(/^HTTP\/1\.1 403 .*127\.0\.0\.1, which is not a public address$/su),
    expect.stringMatching(/^HTTP\/1\.1 403 .*the request holds a secret$/su),
  ]);
});
