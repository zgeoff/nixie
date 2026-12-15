import { expect, test } from 'bun:test';
import { callStartedCodec, readDoNotDisturb, readRunningCall } from '@heynixie/calls';
import { nixieSchema } from '@heynixie/db/migration';
import { runProjectionRebuild, withWriteTransaction, writeRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { seedPurchase } from '@heynixie/wallet/test-utils';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { runtimeFeatures } from '../feature/runtime-features';
import { buildServerLog } from './build-server-log';

async function setupTest() {
  const base = await startTestLog();

  const log = buildServerLog(base.writer, base.log.deploymentKey);

  const migration = nixieSchema.migrations.find(
    (candidate) => candidate.name === 'remove the retired read-only rule ID',
  );

  invariant(migration);

  return {
    log,
    clock: base.clock,
    runMigration: () => withWriteTransaction(log.writer, (tx) => migration.up(tx)),
    readStored: async () => {
      const decisions = await sql`select sequence, decision from records
        where decision is not null order by sequence`.execute(log.writer.db);

      const fires = await sql`select rule_id, last_fired_at from rule_fires
        order by rule_id`.execute(log.writer.db);

      const changes = await sql`select sequence, projection, row_key from projection_changes
        where projection = 'rule_fires' order by sequence, row_key`.execute(log.writer.db);

      return { decisions: decisions.rows, fires: fires.rows, changes: changes.rows };
    },
  };
}

test('it gives the same rows after a projection rebuild as it left, with no row naming the ID', async () => {
  const ctx = await setupTest();

  const definitions = { snapshotHash: 'sha256:aa11', personaVersion: 'p1' };

  await writeRecords(ctx.log, [
    {
      kind: 'tool_called',
      definitions,
      thread: 'conversation',
      decision: { outcome: 'allow', stage: 3, rule: { id: 'slice1.read-only', revision: 1 } },
    },
    {
      kind: 'tool_called',
      definitions,
      thread: 'conversation',
      decision: { outcome: 'deny', stage: 3, rule: { id: 'slice1.read-only', revision: 1 } },
    },
    {
      kind: 'tool_called',
      definitions,
      thread: 'conversation',
      decision: { outcome: 'allow', stage: 3, rule: { id: 'allow-sends', revision: 2 } },
    },
  ]);

  const before = await ctx.readStored();

  await ctx.runMigration();

  const migrated = await ctx.readStored();

  await runProjectionRebuild(ctx.log);

  const rebuilt = await ctx.readStored();

  expect(before.fires).toStrictEqual([
    { rule_id: 'allow-sends', last_fired_at: expect.any(Number) },
    { rule_id: 'slice1.read-only', last_fired_at: expect.any(Number) },
  ]);

  expect(migrated.decisions).toStrictEqual([
    { sequence: 1, decision: '{"outcome":"allow","stage":3,"rule":null}' },
    { sequence: 2, decision: '{"outcome":"deny","stage":3,"rule":null}' },
    {
      sequence: 3,
      decision: '{"outcome":"allow","stage":3,"rule":{"id":"allow-sends","revision":2}}',
    },
  ]);

  expect(rebuilt).toStrictEqual(migrated);
  expect(JSON.stringify(rebuilt)).not.toContain('slice1.read-only');
});

test('it rebuilds phone claims and purchases without starting either feature', async () => {
  const ctx = await setupTest();

  const definitions = { snapshotHash: 'sha256:bb22', personaVersion: 'p2' };

  await writeRecords(ctx.log, [
    {
      kind: 'phone.send_claimed',
      definitions,
      payload: { actionID: 'action-7', messageID: 'message-1', shortID: 'c7' },
    },
  ]);

  await seedPurchase({ ...ctx, definitions: () => definitions }, { purchase: 'order-2' });
  await runProjectionRebuild(ctx.log);

  const stored =
    await sql`select message_id, purchase from phone_send_claims cross join wallet_purchases`.execute(
      ctx.log.writer.db,
    );

  expect(stored.rows).toStrictEqual([{ message_id: 'message-1', purchase: 'order-2' }]);

  expect(
    ctx.log.projections
      .map((projection) => projection.table)
      .filter((table) => /^(?:phone_|vault_|wallet_)/u.test(table)),
  ).toStrictEqual([
    'phone_texts',
    'phone_send_claims',
    'vault_groups',
    'vault_entries',
    'vault_lock',
    'vault_lock_copies',
    'wallet_purchases',
  ]);
});

test('it installs each history projection that a runtime feature declares exactly once', async () => {
  const ctx = await setupTest();

  const missingOrRepeated = runtimeFeatures
    .flatMap((feature) => feature.history.projections)
    .filter(
      (declared) => ctx.log.projections.filter((installed) => installed === declared).length !== 1,
    )
    .map((projection) => projection.table);

  expect(missingOrRepeated).toStrictEqual([]);
});

test('it rebuilds call history and do not disturb without starting the voice feature', async () => {
  const ctx = await setupTest();

  const definitions = { snapshotHash: 'sha256:ac11', personaVersion: 'p4' };

  await writeRecords(ctx.log, [
    {
      kind: callStartedCodec.kind,
      definitions,
      payload: callStartedCodec.encode({
        callID: 'orchid',
        taskID: 'greenhouse',
        carryingSession: 'window',
        startedBy: 'you',
      }),
    },
    { kind: 'call.do_not_disturb_set', definitions, payload: { on: true } },
  ]);

  await runProjectionRebuild(ctx.log);

  const call = await readRunningCall(ctx.log.writer.db);
  const quiet = await readDoNotDisturb(ctx.log.writer.db);

  expect(call).toStrictEqual({
    callID: 'orchid',
    taskID: 'greenhouse',
    state: 'connecting',
    startedBy: 'you',
    carryingSession: 'window',
    startedAtMs: expect.any(Number),
    answeredAtMs: null,
    connectedAtMs: null,
    endedAtMs: null,
    endedBy: null,
    minutes: 0,
    rangSequence: null,
  });

  expect(quiet).toBe(true);
});
