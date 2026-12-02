import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { toolNamesMigration } from './0113-tool-names-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    writeVersion: async (hash: string, rule: unknown) => {
      await sql`insert into rule_versions (rule_hash, rule) values (${hash}, ${JSON.stringify(rule)})`.execute(
        db,
      );
    },
    writeRecord: async (kind: string, payload: unknown) => {
      await sql`insert into records (recorded_at, kind, snapshot_hash, payload)
        values (1, ${kind}, 'snapshot', ${JSON.stringify(payload)})`.execute(db);
    },
    writeAction: async (actionID: string, tool: string, status: string) => {
      await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
        values (1, 1, 'task.created', 'snapshot', '{}') on conflict do nothing`.execute(db);

      await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
        committed_steps, step_errors, claimable_at, created_sequence, updated_sequence)
        values ('t1', 0, 'waiting', 1, 1, 1, 0, 0, 1, 1) on conflict do nothing`.execute(db);

      await sql`insert into actions (action_id, task_id, step_key, action_hash, tool, status,
          attempt_count, attempt_open, next_attempt_at, queued_sequence, updated_sequence,
          risk_class, is_approved, unknown_streak, runs_in_step, refused_count, is_runner)
        values (${actionID}, 't1', 's1', 'h1', ${tool}, ${status}, 0, 0, 0, 1, 1, 'routine', 0, 0, 0,
          0, 0)`.execute(db);

      await sql`insert into records (recorded_at, kind, snapshot_hash, payload)
        values (1, 'action.queued', 'snapshot',
          ${JSON.stringify({ actionID, tool, taskID: 't1' })})`.execute(db);
    },
    runMigration: () => db.transaction().execute((tx) => toolNamesMigration.up(tx)),
    readVersions: () =>
      readQueryRows(
        sql`select rule_hash, rule from rule_versions order by rule_hash`,
        db,
        z.object({ rule_hash: z.string(), rule: z.string() }),
      ),
    readPayloads: async (kind: string) => {
      const rows = await readQueryRows(
        sql`select payload from records where kind = ${kind} order by sequence`,
        db,
        z.object({ payload: z.string() }),
      );

      return rows.map((row): unknown => JSON.parse(row.payload));
    },
  };
}

test('it moves the schema to version 113, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(toolNamesMigration) + 1).toBe(113);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(113);
});

test('it rewrites the tools of a stored rule to the new names, sorted and with no repeat, under the hash of its canonical JSON', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('a'.repeat(64), {
    id: 'r',
    outcome: 'allow',
    tools: ['web_fetch', 'tasks.list/sandbox', 'web.fetch', 'search'],
    note: 'n',
  });

  await ctx.runMigration();

  const hasher = new Bun.CryptoHasher('sha256');

  hasher.update(
    '{"id":"r","note":"n","outcome":"allow","tools":["task.list/sandbox","web.fetch","web.search"]}',
  );

  const versions = await ctx.readVersions();

  expect(versions).toStrictEqual([
    {
      rule_hash: hasher.digest('hex'),
      rule: JSON.stringify({
        id: 'r',
        outcome: 'allow',
        tools: ['task.list/sandbox', 'web.fetch', 'web.search'],
        note: 'n',
      }),
    },
  ]);
});

test('it leaves a rule that names no old tool as it is, with its hash', async () => {
  const ctx = await setupTest();

  const rule = { id: 'r', outcome: 'allow', tools: ['task.list', 'time.now'] };

  await ctx.writeVersion('b'.repeat(64), rule);
  await ctx.runMigration();

  const versions = await ctx.readVersions();

  expect(versions).toStrictEqual([{ rule_hash: 'b'.repeat(64), rule: JSON.stringify(rule) }]);
});

test('it repoints each column that names the hash of a rewritten rule, so the rule still names the new tool', async () => {
  const ctx = await setupTest();

  const old = 'a'.repeat(64);

  await ctx.writeVersion(old, { id: 'r', outcome: 'allow', tools: ['tasks.list'] });

  await sql`insert into rules (rule_id, revision, rule_hash, origin, created_at, updated_at)
    values ('r', 1, ${old}, 'nixie', 1, 1)`.execute(ctx.db);

  await sql`insert into seeded_rules (rule_id, rule_hash) values ('r', ${old})`.execute(ctx.db);
  await ctx.runMigration();

  const [version] = await ctx.readVersions();

  const held = await sql`select (select rule_hash from rules) as rules,
    (select rule_hash from seeded_rules) as seeded`.execute(ctx.db);

  expect(JSON.parse(version?.rule ?? '{}')).toStrictEqual({
    id: 'r',
    outcome: 'allow',
    tools: ['task.list'],
  });

  expect(held.rows).toStrictEqual([{ rules: version?.rule_hash, seeded: version?.rule_hash }]);
});

test('it rewrites the tool of each call record, and leaves a record of another tool', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('tool_called', { callID: 'c1', tool: 'tasks.list' });
  await ctx.writeRecord('tool_called', { callID: 'c2', tool: 'task.start' });
  await ctx.runMigration();

  const payloads = await ctx.readPayloads('tool_called');

  expect(payloads).toStrictEqual([
    { callID: 'c1', tool: 'task.list' },
    { callID: 'c2', tool: 'task.start' },
  ]);
});

test('it counts a call made under the old name against the cap of the renamed tool', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('tool_called', { callID: 'c1', tool: 'search', taskRunID: 'run-1' });
  await ctx.runMigration();

  const counted = await sql`select count(*) as count from records
    where kind = 'tool_called' and json_extract(payload, '$.tool') = 'web.search'
      and json_extract(payload, '$.taskRunID') = 'run-1'`.execute(ctx.db);

  expect(counted.rows).toStrictEqual([{ count: 1 }]);
});

test('it rewrites the tool of an action that is not finished, and leaves a finished one', async () => {
  const ctx = await setupTest();

  await ctx.writeAction('a1', 'device.addPackage', 'pending');
  await ctx.writeAction('a2', 'log.forget', 'unknown');
  await ctx.writeAction('a3', 'places.propose', 'done');
  await ctx.runMigration();

  const actions = await sql`select action_id, tool from actions order by action_id`.execute(ctx.db);

  expect(actions.rows).toStrictEqual([
    { action_id: 'a1', tool: 'device.add_package' },
    { action_id: 'a2', tool: 'forget.message' },
    { action_id: 'a3', tool: 'places.propose' },
  ]);

  const queued = await ctx.readPayloads('action.queued');

  expect(queued).toStrictEqual([
    { actionID: 'a1', tool: 'device.add_package', taskID: 't1' },
    { actionID: 'a2', tool: 'forget.message', taskID: 't1' },
    { actionID: 'a3', tool: 'places.propose', taskID: 't1' },
  ]);
});

test('it moves the budgets of a renamed paid tool with their spend', async () => {
  const ctx = await setupTest();

  await sql`insert into budget_charges
    (charge_id, budget_id, period_start, amount_micros, for_kind, for_id, credited, ledger_key)
    values ('c1', 'search-day', '2026-10-16', 12_000, 'tool_call', 't1', 0,
      'budget:search-day|micros:USD|day|2026-10-16'),
    ('c2', 'listen-month', '2026-10-01', 7000, 'tool_call', 't2', 0,
      'budget:listen-month|micros:USD|month|2026-10-01'),
    ('c3', 'image.draw-day', '2026-10-16', 5000, 'tool_call', 't3', 0,
      'budget:image.draw-day|micros:USD|day|2026-10-16')`.execute(ctx.db);

  await sql`insert into spend_ledger (ledger_key, counter, unit, period_kind, period_start, amount)
    values ('budget:search-day|micros:USD|day|2026-10-16', 'budget:search-day', 'micros:USD', 'day',
      '2026-10-16', 12_000),
    ('budget:listen-month|micros:USD|month|2026-10-01', 'budget:listen-month', 'micros:USD',
      'month', '2026-10-01', 7000),
    ('budget:image.draw-day|micros:USD|day|2026-10-16', 'budget:image.draw-day', 'micros:USD',
      'day', '2026-10-16', 5000)`.execute(ctx.db);

  await ctx.writeRecord('budget.charged', {
    chargeID: 'c1',
    budgetID: 'search-day',
    periodStart: '2026-10-16',
    ledgerKey: 'budget:search-day|micros:USD|day|2026-10-16',
    amountMicros: 12_000,
    for: { kind: 'tool_call', id: 't1' },
  });

  await ctx.runMigration();

  const charges = await sql`select charge_id, budget_id, ledger_key from budget_charges
    order by charge_id`.execute(ctx.db);

  const ledger = await sql`select ledger_key, counter, amount from spend_ledger
    order by ledger_key`.execute(ctx.db);

  expect(charges.rows).toStrictEqual([
    {
      charge_id: 'c1',
      budget_id: 'web.search-day',
      ledger_key: 'budget:web.search-day|micros:USD|day|2026-10-16',
    },
    {
      charge_id: 'c2',
      budget_id: 'audio.listen-month',
      ledger_key: 'budget:audio.listen-month|micros:USD|month|2026-10-01',
    },
    {
      charge_id: 'c3',
      budget_id: 'image.draw-day',
      ledger_key: 'budget:image.draw-day|micros:USD|day|2026-10-16',
    },
  ]);

  expect(ledger.rows).toStrictEqual([
    {
      ledger_key: 'budget:audio.listen-month|micros:USD|month|2026-10-01',
      counter: 'budget:audio.listen-month',
      amount: 7000,
    },
    {
      ledger_key: 'budget:image.draw-day|micros:USD|day|2026-10-16',
      counter: 'budget:image.draw-day',
      amount: 5000,
    },
    {
      ledger_key: 'budget:web.search-day|micros:USD|day|2026-10-16',
      counter: 'budget:web.search-day',
      amount: 12_000,
    },
  ]);

  const charged = await ctx.readPayloads('budget.charged');

  expect(charged).toStrictEqual([
    {
      chargeID: 'c1',
      budgetID: 'web.search-day',
      periodStart: '2026-10-16',
      ledgerKey: 'budget:web.search-day|micros:USD|day|2026-10-16',
      amountMicros: 12_000,
      for: { kind: 'tool_call', id: 't1' },
    },
  ]);
});
