import { expect, test } from 'bun:test';
import { KeyStoreBusyError, writeKeyStoreCheckpoint } from '@heynixie/log/storage';
import { seedMemoryProposal } from './seed-memory-proposal';
import { startKeyStoreReader } from './start-key-store-reader';
import { startTestMemory } from './start-test-memory';

test('it blocks a key store checkpoint while it holds its read', async () => {
  const memory = await startTestMemory({ keyStoreBusyTimeoutMs: 50 });

  await seedMemoryProposal(memory, { text: 'Likes jazz' });
  await startKeyStoreReader(memory.dataDir);

  await expect(writeKeyStoreCheckpoint(memory.log, null)).rejects.toBeInstanceOf(KeyStoreBusyError);
});

test('it lets a key store checkpoint finish once released', async () => {
  const memory = await startTestMemory();

  await seedMemoryProposal(memory, { text: 'Likes jazz' });

  const reader = await startKeyStoreReader(memory.dataDir);

  await reader.release();

  await expect(writeKeyStoreCheckpoint(memory.log, null)).toResolve();
});
