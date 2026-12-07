import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { registerStorageConformance } from '@earendil-works/pi-durable/testing';
import { createRemoteStorage } from './create-remote-storage.ts';
import { openBunSqliteDatabase } from './open-bun-sqlite-database.ts';
import { serveStorage } from './serve-storage.ts';

registerStorageConformance({ describe, expect, it }, 'bun:sqlite, in process', async (use) => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-durable-guest-'));
  const storage = await SqliteStorage.open(openBunSqliteDatabase(join(folder, 'store.db')), {
    prefix: 'pi_',
  });

  try {
    await use(storage);
  } finally {
    await storage.close(BACKGROUND_CONTEXT).catch(() => undefined);
    await rm(folder, { recursive: true, force: true });
  }
});

registerStorageConformance({ describe, expect, it }, 'bun:sqlite, over a socket', async (use) => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-durable-guest-'));
  const hostStorage = await SqliteStorage.open(openBunSqliteDatabase(join(folder, 'store.db')), {
    prefix: 'pi_',
  });
  const host = await serveStorage(hostStorage, join(folder, 'store.sock'));
  const remote = await createRemoteStorage(join(folder, 'store.sock'));

  try {
    await use(remote.storage);
  } finally {
    remote.socket.destroy();
    await host.stop();
    await hostStorage.close(BACKGROUND_CONTEXT).catch(() => undefined);
    await rm(folder, { recursive: true, force: true });
  }
});
