import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDatabaseCopies, localDataStorage, writeDataBackup } from '@heynixie/log/storage';
import { createMemoryItem, startTestMemory } from '@heynixie/memory/test-utils';

async function setupTest() {
  const memory = await startTestMemory();
  const root = await mkdtemp(join(tmpdir(), 'nixie-restore-check-memory-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const directory = join(root, 'copies');

  const writeCopies = () =>
    writeDataBackup({
      storage: localDataStorage,
      dataDir: memory.dataDir,
      directory,
      onCopied: () => {},
    });

  const check = (deploymentKey: CryptoKey) =>
    checkDatabaseCopies({ storage: localDataStorage, directory, deploymentKey, sampleSize: 10 });

  return { memory, writeCopies, check };
}

test('it passes copies whose memory versions decrypt', async () => {
  const ctx = await setupTest();

  await createMemoryItem(ctx.memory.store, { text: 'Water the tomatoes on Sundays.' });

  await ctx.writeCopies();

  const result = await ctx.check(ctx.memory.deploymentKey);

  expect(result).toStrictEqual({ status: 'passed', decrypted: 1 });
});

test('it fails copies whose memory keys the deployment key cannot unwrap', async () => {
  const ctx = await setupTest();

  await createMemoryItem(ctx.memory.store, { text: 'Water the tomatoes on Sundays.' });

  await ctx.writeCopies();

  const otherKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const result = await ctx.check(otherKey);

  expect(result).toStrictEqual({
    status: 'failed',
    problems: [
      expect.stringMatching(/^the text of version 1 of memory item .+ does not decrypt$/u),
    ],
  });
});
