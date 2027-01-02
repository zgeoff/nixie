import { expect, test } from 'bun:test';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CAPSOLVER_HOST } from '@heynixie/solver-capsolver';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixieStarterRules } from '../rules/build-nixie-starter-rules.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { createTestStack } from './create-test-stack.ts';
import { postTestMessage } from './post-test-message.ts';
import { readTestMessages } from './read-test-messages.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeStoreCopy } from './write-store-copy.ts';

async function setupTest() {
  const stack = createTestStack();

  const root = await mkdtemp(join(tmpdir(), 'nixie-installed-store-'));

  stack.defer(() => rm(root, { recursive: true, force: true }));

  return {
    folder: await mkdtemp(join(root, 'first-')),
    otherFolder: await mkdtemp(join(root, 'second-')),
    start: async (store: InstalledStore) => {
      const started = await startNixieHost(
        { ...store, homeZone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          log: throwHookFailure,
        },
      );

      invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return started.nixie;
    },
  };
}

test('it writes a store that starts with the starter rules written at the install time', async () => {
  const ctx = await setupTest();

  const installedAtMs = Date.UTC(2026, 2, 4, 9);

  const store = await writeStoreCopy(ctx.folder, installedAtMs);
  const nixie = await ctx.start(store);
  const listed = await nixie.you.act('rules.list', {});

  invariant(listed.kind === 'done', `the rules read ended ${listed.kind}`);

  const shipped = buildNixieStarterRules(CAPSOLVER_HOST);

  expect(
    listed.value.map((rule) => ({ body: rule.body, version: rule.version, atMs: rule.atMs })),
  ).toIncludeSameMembers(shipped.map((body) => ({ body, version: 1, atMs: installedAtMs })));
});

test('it writes only the data file and the root key, each readable by its owner alone', async () => {
  const ctx = await setupTest();
  const store = await writeStoreCopy(ctx.folder, Date.UTC(2026, 2, 4, 9));
  const names = await readdir(ctx.folder);
  const data = await stat(store.dataPath);
  const key = await stat(store.rootKeyPath);

  expect({
    names: names.toSorted(),
    modes: [data.mode & 0o777, key.mode & 0o777],
  }).toStrictEqual({ names: ['nixie.db', 'root.key'], modes: [0o600, 0o600] });
});

test('it writes the root key its caller gives, on a store that starts with it', async () => {
  const ctx = await setupTest();

  const rootKey = new Uint8Array(32).fill(7);

  const store = await writeStoreCopy(ctx.folder, Date.UTC(2026, 2, 4, 9), rootKey);

  await ctx.start(store);

  const written = await Bun.file(store.rootKeyPath).bytes();

  expect(written).toStrictEqual(rootKey);
});

test('it keeps what one store writes out of the next store it writes for the same time', async () => {
  const ctx = await setupTest();
  const first = await writeStoreCopy(ctx.folder, Date.UTC(2026, 2, 4, 9));
  const firstNixie = await ctx.start(first);

  await postTestMessage(firstNixie.you, { message: 'Water the ferns' });

  const second = await writeStoreCopy(ctx.otherFolder, Date.UTC(2026, 2, 4, 9));
  const secondNixie = await ctx.start(second);
  const read = await readTestMessages(secondNixie.you);

  expect(read).toMatchObject({ kind: 'done', value: [] });
});
