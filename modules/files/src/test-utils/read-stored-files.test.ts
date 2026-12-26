import { expect, test } from 'bun:test';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import { files } from '../files.ts';
import { createStoreStorage } from '../storage/create-store-storage.ts';
import { createShed } from './create-shed.ts';
import { readStoredFiles } from './read-stored-files.ts';

async function setupTest() {
  const shed = createShed();
  const placed: { storage: ReturnType<typeof createStoreStorage> | null } = { storage: null };

  const service = files.create({
    storage: {
      isInStore: true,
      write: (id, sealed) => placed.storage?.write(id, sealed) ?? Promise.resolve(),
      read: (id) => placed.storage?.read(id) ?? Promise.resolve(null),
      remove: (id) => placed.storage?.remove(id) ?? Promise.resolve(),
    },
    userID: 'user',
    threadType: 'desk.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [],
  });

  const testHost = await startTestHost({
    features: [shed.feature],
    services: [service, buildSubjectsService('desk', ['thread'])],
  });

  placed.storage = createStoreStorage(testHost.store);

  return {
    paint: () => testHost.capability().actByName('shed.paint', { subject: 'beans' }),
    readStored: () => readStoredFiles(testHost.store),
  };
}

test('#readStoredFiles reads each saved file and the bytes the store holds', async () => {
  const ctx = await setupTest();

  await ctx.paint();

  const stored = await ctx.readStored();

  expect(stored).toStrictEqual({
    files: [{ fileID: expect.any(String), state: 'saved' }],
    contents: 1,
  });
});
