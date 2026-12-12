import { expect, test } from 'bun:test';
import { readServerRows } from '../rows/read-server-rows';
import { buildServerFacts } from './build-server-facts';
import { seedTrustedServerProposal } from './seed-trusted-server-proposal';
import { startTestMcp } from './start-test-mcp';

test('it answers an open proposal for a server, and the server joins as added', async () => {
  const ctx = await startTestMcp();
  const proposalID = await seedTrustedServerProposal(ctx.context, 'tracker', buildServerFacts());
  const held = await readServerRows(ctx.log.writer.db);

  await ctx.answer(proposalID, 'approve');

  const added = await readServerRows(ctx.log.writer.db);

  expect([held[0]?.state, added[0]?.state]).toStrictEqual(['held', 'added']);
});
