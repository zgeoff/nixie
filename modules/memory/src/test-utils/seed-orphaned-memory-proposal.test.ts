import { expect, test } from 'bun:test';
import type { MemoryTables } from '../types';
import { seedOrphanedMemoryProposal } from './seed-orphaned-memory-proposal';
import { startTestMemory } from './start-test-memory';

test('it keeps the memory proposal row and drops its shared row', async () => {
  const memory = await startTestMemory();
  const seeded = await seedOrphanedMemoryProposal(memory, { text: 'Grows chillies indoors' });

  const memoryRows = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_proposals')
    .select('proposal_id')
    .execute();

  const sharedRows = await memory.writer.db
    .$extendTables<{ proposals: { proposal_id: string } }>()
    .selectFrom('proposals')
    .select('proposal_id')
    .execute();

  expect({ memoryRows, sharedRows }).toStrictEqual({
    memoryRows: [{ proposal_id: seeded.proposalID }],
    sharedRows: [],
  });
});
