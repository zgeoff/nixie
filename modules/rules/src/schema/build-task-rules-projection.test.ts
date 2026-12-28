import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { buildGrantOffersMigration } from './build-grant-offers-migration.ts';
import { buildTaskRuleCardsMigration } from './build-task-rule-cards-migration.ts';
import { buildTaskRulesMigration } from './build-task-rules-migration.ts';
import { buildTaskRulesProjection } from './build-task-rules-projection.ts';
import type { RulesTables } from './rules-tables.ts';

test('it keeps the link from a rule to its task after forgetting and rebuilding', async () => {
  const ctx = await createProjectionStore({
    owner: buildOwner<RulesTables>('rules', [
      buildTaskRulesMigration(),
      buildTaskRuleCardsMigration(),
      buildGrantOffersMigration(),
    ]),
    projection: buildTaskRulesProjection(),
    readRows: (db) => db.selectFrom('rules_task_rules').select(['task_id', 'event_id']).execute(),
  });

  const subject = { type: 'rules.rule', id: 'item-1' };

  await ctx.append(
    {
      kind: 'rules.task-rule-written',
      subject,
      clear: {
        taskType: 'tasks.task',
        taskID: 'task-1',
        actionID: 'action-1',
        change: 'added',
        version: 1,
        blocks: 0,
      },
    },
    1000,
  );

  const trimmed = await ctx.append(
    {
      kind: 'rules.task-rule-written',
      subject,
      payload: { operations: ['garden.plant'] },
      clear: {
        taskType: 'tasks.task',
        taskID: 'task-1',
        actionID: 'action-1',
        change: 'added',
        version: 2,
        blocks: 0,
      },
    },
    2000,
  );

  await ctx.erase({ subject });

  const kept = [{ task_id: 'task-1', event_id: trimmed.eventID }] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
