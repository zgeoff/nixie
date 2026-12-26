import { expect, test } from 'bun:test';
import { readInstalledStore } from './read-installed-store.ts';

test('it runs one install for every read of the same time and key, and another for another time', async () => {
  const installedAtMs = Date.UTC(2026, 2, 4, 9);

  const [first, again, later] = await Promise.all([
    readInstalledStore(installedAtMs),
    readInstalledStore(installedAtMs),
    readInstalledStore(installedAtMs + 60_000),
  ]);

  expect({
    isShared: first.data === again.data,
    isLaterShared: first.data === later.data,
    keys: [first.rootKey, later.rootKey],
  }).toStrictEqual({ isShared: true, isLaterShared: false, keys: [again.rootKey, again.rootKey] });
});
