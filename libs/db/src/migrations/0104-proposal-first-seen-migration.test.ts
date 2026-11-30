import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { proposalFirstSeenMigration } from './0104-proposal-first-seen-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: proposalFirstSeenMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => proposalFirstSeenMigration.up(tx)),
    writeRecord: async (kind: string, payload: unknown) => {
      await sql`insert into records (recorded_at, kind, snapshot_hash, payload)
        values (1000, ${kind}, 'snapshot', ${JSON.stringify(payload)})`.execute(db);
    },
    writeProposal: async (proposalID: string, state: string) => {
      await sql`insert into proposals (
          proposal_id, short_id, family, kind, risk_class, action_hash, cause,
          created_sequence, created_at, lapses_at, state
        ) values (
          ${proposalID}, ${proposalID}, 'skill', 'internal_change', 'routine', 'hash', 'skill_write',
          1, 1000, 2000, ${state}
        )`.execute(db);
    },
  };
}

test('it is the migration of version 104', () => {
  expect(nixieSchema.migrations.indexOf(proposalFirstSeenMigration) + 1).toBe(104);
});

test('it adds the column to a populated database of the release before and fills it', async () => {
  const ctx = await setupTest();

  await ctx.writeProposal('seen-twice', 'pending');
  await ctx.writeProposal('never-seen', 'pending');
  await ctx.writeRecord('proposals.seen', { proposalID: 'seen-twice', seenAt: 1500 });
  await ctx.writeRecord('proposals.seen', { proposalID: 'seen-twice', seenAt: 1800 });
  await ctx.upgrade();

  const rows = await sql`select proposal_id, first_seen_at from proposals
    order by proposal_id`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    { proposal_id: 'never-seen', first_seen_at: null },
    { proposal_id: 'seen-twice', first_seen_at: 1500 },
  ]);
});
