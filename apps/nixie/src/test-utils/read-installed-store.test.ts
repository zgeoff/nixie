import { expect, test } from 'bun:test';
import { isDeepStrictEqual } from 'node:util';
import { recordWorkers } from '@heynixie/store-sqlite/test-utils';
import { readInstalledStore } from './read-installed-store.ts';

test('it runs one install for every read of the same time and key, and another for another time', async () => {
  const installedAtMs = Date.UTC(2026, 2, 4, 9);
  const workers = recordWorkers();

  const later = await readInstalledStore(installedAtMs + 60_000);

  const [first, again] = await Promise.all([
    readInstalledStore(installedAtMs),
    readInstalledStore(installedAtMs),
  ]);

  expect({
    isShared: first.data === again.data,
    isLaterShared: first.data === later.data,
    sameKeys: isDeepStrictEqual([first.rootKey, later.rootKey], [again.rootKey, again.rootKey]),
    workers: workers.length,
  }).toStrictEqual({ isShared: true, isLaterShared: false, sameKeys: true, workers: 0 });
});
