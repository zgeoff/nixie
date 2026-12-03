import { expect, test } from 'bun:test';
import { startTestAPI } from '@heynixie/api/test-utils';
import { readQueryRows } from '@heynixie/db/database';
import { sql } from 'kysely';
import { z } from 'zod';
import { seedClosedRuleProposal } from './seed-closed-rule-proposal';

async function setupTest() {
  const api = await startTestAPI();

  return {
    api,
    readClosed: () =>
      readQueryRows(
        sql`select proposal_hash from closed_rule_proposals`,
        api.writer.db,
        z.object({ proposal_hash: z.string() }),
      ),
  };
}

test('it closes a rule proposal by its hash', async () => {
  const ctx = await setupTest();

  await seedClosedRuleProposal(ctx.api.writer, 'hash-plum');

  const closed = await ctx.readClosed();

  expect(closed).toStrictEqual([{ proposal_hash: 'hash-plum' }]);
});
