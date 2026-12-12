import type { SeedProposalRequest, SeededProposal } from './seed-memory-proposal';
import { seedMemoryProposal } from './seed-memory-proposal';
import type { TestMemory } from './start-test-memory';

// Writes an open memory proposal, then drops its shared row, as a store that lost the row holds it.
export async function seedOrphanedMemoryProposal(
  memory: Pick<TestMemory, 'log'>,
  request: SeedProposalRequest,
): Promise<SeededProposal> {
  const seeded = await seedMemoryProposal(memory, request);

  await memory.log.writer.db
    .$extendTables<{ proposals: { proposal_id: string } }>()
    .deleteFrom('proposals')
    .where('proposal_id', '=', seeded.proposalID)
    .execute();

  return seeded;
}
