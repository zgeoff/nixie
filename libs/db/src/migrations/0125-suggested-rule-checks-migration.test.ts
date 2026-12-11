import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { suggestedRuleChecksMigration } from './0125-suggested-rule-checks-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: suggestedRuleChecksMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    upgrade: () => db.transaction().execute((tx) => suggestedRuleChecksMigration.up(tx)),
    writeGroup: async (groupHash: string, checkedSequence: number | null): Promise<void> => {
      await sql`insert into suggested_rule_groups (group_hash, checked_sequence)
        values (${groupHash}, ${checkedSequence})`.execute(db);
    },
    writeChange: async (rowKey: string, row: object): Promise<void> => {
      const records = await readQueryRows(
        sql`insert into records (recorded_at, kind, snapshot_hash, payload)
          values (1, 'policy.action_answered', 'snapshot', '{}')
          returning sequence`,
        db,
        z.object({ sequence: z.number() }),
      );

      await sql`insert into projection_changes (sequence, projection, row_key, row)
        values (${records[0]?.sequence}, 'suggested_rule_groups', ${rowKey}, ${JSON.stringify(row)})`.execute(
        db,
      );
    },
    readChecks: async () => {
      const result =
        await sql`select group_hash, checked_sequence from suggested_rule_checks order by group_hash`.execute(
          db,
        );

      return result.rows;
    },
    readGroupColumns: async () => {
      const columns = await readQueryRows(
        sql`select name from pragma_table_info('suggested_rule_groups')`,
        db,
        z.object({ name: z.string() }),
      );

      return columns.map((column) => column.name);
    },
    readChangeRows: async () => {
      const result =
        await sql`select row from projection_changes where projection = 'suggested_rule_groups'`.execute(
          db,
        );

      return result.rows;
    },
  };
}

test('it is the migration of version 125', () => {
  expect(nixieSchema.migrations.indexOf(suggestedRuleChecksMigration) + 1).toStrictEqual(125);
});

test('it moves the last check of each checked group into its own table', async () => {
  const ctx = await setupTest();

  await ctx.writeGroup('group-kettle', 43);
  await ctx.writeGroup('group-teapot', null);
  await ctx.upgrade();

  const checks = await ctx.readChecks();

  expect(checks).toStrictEqual([{ group_hash: 'group-kettle', checked_sequence: 43 }]);
});

test('it drops the last check from the groups table', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readGroupColumns();

  expect(columns).toStrictEqual(['group_hash', 'quiet_until', 'proposal_id', 'lapsed_at']);
});

test('it raises the oldest reader to this migration, because an older build reads the dropped column', () => {
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(125);
});

test('it drops the last check from the change rows of the groups', async () => {
  const ctx = await setupTest();

  await ctx.writeChange('group-kettle', {
    group_hash: 'group-kettle',
    quiet_until: null,
    proposal_id: null,
    checked_sequence: 43,
    lapsed_at: null,
  });

  await ctx.upgrade();

  const changes = await ctx.readChangeRows();

  expect(changes).toStrictEqual([
    {
      row: JSON.stringify({
        group_hash: 'group-kettle',
        quiet_until: null,
        proposal_id: null,
        lapsed_at: null,
      }),
    },
  ]);
});

test('it keeps each moved check when it runs again', async () => {
  const ctx = await setupTest();

  await ctx.writeGroup('group-kettle', 43);
  await ctx.upgrade();
  await ctx.upgrade();

  const checks = await ctx.readChecks();

  expect(checks).toStrictEqual([{ group_hash: 'group-kettle', checked_sequence: 43 }]);
});
