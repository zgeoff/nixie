import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { buildGrantOffersMigration } from './build-grant-offers-migration.ts';
import { buildGrantOffersProjection } from './build-grant-offers-projection.ts';
import { buildTaskRuleCardsMigration } from './build-task-rule-cards-migration.ts';
import { buildTaskRulesMigration } from './build-task-rules-migration.ts';
import type { RulesTables } from './rules-tables.ts';

test('it keeps the pending offer after forgetting and rebuilding', async () => {
  const ctx = await createProjectionStore({
    owner: buildOwner<RulesTables>('rules', [
      buildTaskRulesMigration(),
      buildTaskRuleCardsMigration(),
      buildGrantOffersMigration(),
    ]),
    projection: buildGrantOffersProjection(),
    readRows: (db) => db.selectFrom('rules_grant_offers').select(['offer_id', 'cause']).execute(),
  });

  const subject = { type: 'rules.grant-offer', id: 'item-1' };
  const restored = { operations: ['operation-fingerprint'], places: ['place-fingerprint'] };

  await ctx.append(
    {
      kind: 'rules.grant-offered',
      subject,
      clear: { subjectType: 'tasks.task', subjectID: 'task-1', cause: [], restored },
    },
    1000,
  );

  await ctx.erase({ subject });

  const kept = [{ offer_id: subject.id, cause: JSON.stringify({ cause: [], restored }) }] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
