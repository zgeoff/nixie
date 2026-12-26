import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { defineFeature, field } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { askProxy } from '@heynixie/network/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { buildVisitFeature, createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { threads } from '@heynixie/threads';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import type { NetworkSettings } from './pick-network-settings.ts';
import { systemIDs } from './system-ids.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

interface LaneDeps {
  readonly networkSettings: NetworkSettings;
  readonly mountedSecrets: Set<string>;
}

interface GateScope extends Scope {
  readonly name: 'gate';
  readonly tables: object;
  readonly subjects: never;
}

function setupTest() {
  const stack = createTestStack();
  const sourceFolder = join(import.meta.dir, '..');

  return {
    // Starts nixie with a feature whose sandbox is on the public web, and returns what the sandbox's
    // proxy answers when a guest asks for the URL.
    startLane: async (deps: LaneDeps) => {
      const folder = mkdtempSync(join(tmpdir(), 'nixie-lane-'));

      stack.defer(() => {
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

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      const visited = await started.nixie.you.actByName('kinds.visit', {});

      invariant(visited.kind === 'done', visited.kind);

      const box = await lane.open({ action: visited.actionID });

      const [forward] = fake.held.get(box.sandboxID)?.forwards ?? [];

      return (url: string) => askProxy(forward?.hostPort ?? 0, `GET ${url} HTTP/1.1\r\n\r\n`);
    },

    // Starts nixie with a gate whose bell rang just now, and returns what a wait of the conversation for
    // the bell has just missed.
    readMissedRing: async (
      formatRing: (rangAt: string, note: string, reminder: string) => string,
    ) => {
      const folder = mkdtempSync(join(tmpdir(), 'nixie-gate-'));

      stack.defer(() => {
        rmSync(folder, { recursive: true, force: true });
      });

      const store = await writeInstalledStore(folder);

      const rang = threads.messages.type({
        value: z.object({
          rangAtMs: field.time(),
          note: field.outsideText(),
          reminder: field.modelText(),
        }),
        formatWords: (shown) => formatRing(String(shown.rangAtMs), shown.note, shown.reminder),
        formatUserWords: () => 'Somebody rang your bell.',
      });

      const offers = {
        rang: {
          description: 'The bell rings.',
          match: z.object({}),
          whileRunning: 'count',
          message: rang,
        },
      } as const;

      const kit = defineFeature<object>()({
        name: 'gate',
        subjects: {},
        migrations: [],
        uses: {
          threads: threads.messages.use({ rang }),
          triggers: threads.triggers.offer<GateScope, typeof offers>({
            offers,
            readRecent: (tx) =>
              Promise.resolve([
                {
                  atMs: tx.nowMs,
                  name: 'rang',
                  value: {
                    rangAtMs: Date.parse('2027-06-01T08:30Z'),
                    note: 'the courier',
                    reminder: 'Sign for the seeds.',
                  },
                  copies: [],
                },
              ]),
          }),
        },
      });

      const started = await startTestNixie({
        config: { ...store, homeZone: 'Asia/Tokyo' },
        add: () => ({
          features: [kit.feature({ operations: {} })],
          rows: { 'gate.rang': ['conversation'] },
        }),
        deps: { clock: systemClock, ids: systemIDs, log: throwHookFailure },
      });

      invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      const set = await started.nixie.you.actByName('threads.wait', {
        when: { on: 'gate.rang', match: {} },
        threadID: CONVERSATION_THREAD_ID,
      });

      return set.kind === 'done' ? z.object({ recent: z.unknown() }).parse(set.value).recent : set;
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

test('it words what a new wait just missed as its message would read, with the time in your zone and outside words fenced', async () => {
  const ctx = setupTest();

  const recent = await ctx.readMissedRing((rangAt, note) => `The bell rang at ${rangAt}: ${note}`);

  expect(recent).toStrictEqual([
    {
      atMs: expect.any(Number),
      text: expect.stringMatching(
        /^The bell rang at 2027-06-01T17:30:00\+09:00 \(Tuesday\): <tool-result source="untrusted" fence="(?<fence>[0-9a-f]{12})">\nthe courier\n<\/tool-result fence="\k<fence>">$/u,
      ),
    },
  ]);
});

test('it puts what a model wrote in a block of its own in what a new wait just missed', async () => {
  const ctx = setupTest();

  const recent = await ctx.readMissedRing((_rangAt, _note, reminder) => reminder);

  expect(recent).toStrictEqual([
    {
      atMs: expect.any(Number),
      text: expect.stringMatching(
        /^<model-text id="(?<id>[0-9a-f]{12})">Sign for the seeds\.<\/model-text id="\k<id>">$/u,
      ),
    },
  ]);
});

test('it sets a wait whose missed match no words can show, and says so in place of the words', async () => {
  const ctx = setupTest();

  const recent = await ctx.readMissedRing(() => {
    throw new Error('the bell has no words');
  });

  expect(recent).toStrictEqual([
    { atMs: expect.any(Number), text: 'nixie could not show this message.' },
  ]);
});
