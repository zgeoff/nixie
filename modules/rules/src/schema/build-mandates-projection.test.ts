import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { buildMandatesMigration } from './build-mandates-migration.ts';
import { buildMandatesProjection } from './build-mandates-projection.ts';
import type { RulesTables } from './rules-tables.ts';

function setupTest() {
  return createProjectionStore({
    owner: buildOwner<RulesTables>('rules', [buildMandatesMigration()]),
    projection: buildMandatesProjection(),
    readRows: (db) => db.selectFrom('rules_mandates').selectAll().execute(),
  });
}

test('it keeps the rules and the end of a mandate, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const subject = { type: 'rules.mandate', id: 'm-1' };

  await ctx.append(
    {
      kind: 'rules.mandate-opened',
      subject,
      clear: { actionID: 'a-1', ruleIDs: ['r-1', 'r-2'], expiresAtMs: 9000 },
    },
    1000,
  );

  await ctx.append({ kind: 'rules.mandate-ended', subject, clear: { ended: 'early' } }, 2000);

  const row = {
    mandate_id: 'm-1',

    // the log gave it none, so its ID stands in
    short_id: 'm-1',
    action_id: 'a-1',
    expires_at_ms: 9000,
    rule_ids: '["r-1","r-2"]',
    ended: 'early' as const,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});
