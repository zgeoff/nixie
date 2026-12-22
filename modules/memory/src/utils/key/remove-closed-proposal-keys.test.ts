import { expect, test } from 'bun:test';
import { stat } from 'node:fs/promises';
import {
  readRecordKeys,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import { getDataFilePath, getWALPath } from '@heynixie/log/storage';
import { seedMemoryProposal } from '../../test-utils/seed-memory-proposal';
import { startKeyStoreReader } from '../../test-utils/start-key-store-reader';
import { startNextTestMemory } from '../../test-utils/start-next-test-memory';
import { startTestMemory } from '../../test-utils/start-test-memory';
import type { MemoryTables } from '../../types';

test('it removes the key of a proposal for a new item when the upgrade lapses the proposal', async () => {
  const memory = await startTestMemory();
  const proposed = await seedMemoryProposal(memory, { text: 'Likes jazz' });

  await memory.store.lapseOpenProposals();

  const row = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_proposals')
    .select('item_id')
    .where('proposal_id', '=', proposed.proposalID)
    .executeTakeFirstOrThrow();

  const keys = await readRecordKeys(memory.log, [row.item_id]);

  expect(keys.get(row.item_id)).toBeUndefined();
});

test('it removes at start a key that a rejected proposal left behind', async () => {
  const memory = await startTestMemory();
  const proposed = await seedMemoryProposal(memory, { text: 'Likes jazz' });

  await withWriteTransaction(memory.writer, (tx) =>
    writeRecordsInTransaction(tx, memory.log, [
      {
        kind: 'memory.proposal_rejected',
        definitions: { snapshotHash: 'sha256:test' },
        payload: { proposalID: proposed.proposalID },
      },
    ]),
  );

  const next = await startNextTestMemory(memory);

  const row = await next.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_proposals')
    .select('item_id')
    .where('proposal_id', '=', proposed.proposalID)
    .executeTakeFirstOrThrow();

  const keys = await readRecordKeys(next.log, [row.item_id]);

  expect(keys.get(row.item_id)).toBeUndefined();
});

test('it never removes the key of a pending proposal at start', async () => {
  const memory = await startTestMemory();
  const proposed = await seedMemoryProposal(memory, { text: 'Likes jazz' });
  const next = await startNextTestMemory(memory);

  const row = await next.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_proposals')
    .select('item_id')
    .where('proposal_id', '=', proposed.proposalID)
    .executeTakeFirstOrThrow();

  const keys = await readRecordKeys(next.log, [row.item_id]);

  expect(keys.get(row.item_id)).toBeInstanceOf(CryptoKey);
});

test('it finishes at the next start a key removal whose checkpoint a reader blocked', async () => {
  const memory = await startTestMemory({ keyStoreBusyTimeoutMs: 50 });

  await seedMemoryProposal(memory, { text: 'Likes jazz' });

  const reader = await startKeyStoreReader(memory.dataDir);

  const blocked = await memory.store
    .lapseOpenProposals()
    .then(() => 'finished')
    .catch(() => 'blocked');

  await reader.release();

  await startNextTestMemory(memory);

  const keysWAL = getWALPath(getDataFilePath(memory.dataDir, 'keys.db'));

  expect(blocked).toBe('blocked');

  await expect(stat(keysWAL)).resolves.toMatchObject({ size: 0 });
});
