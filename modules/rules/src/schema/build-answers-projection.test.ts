import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { buildAnswersProjection } from './build-answers-projection.ts';
import { buildSuggestionsMigration } from './build-suggestions-migration.ts';
import type { RulesTables } from './rules-tables.ts';

function setupTest() {
  return createProjectionStore({
    owner: buildOwner<RulesTables>('rules', [buildSuggestionsMigration()]),
    projection: buildAnswersProjection(),
    readRows: (db) => db.selectFrom('rules_answers').selectAll().execute(),
  });
}

test('it keeps each answer with its choice and its time, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const kept = await ctx.append(
    {
      kind: 'rules.answer-kept',
      subject: { type: 'rules.answer', id: 'a-1' },
      clear: { choice: 'reject', answeredAtMs: 900 },
      payload: { operation: 'desk.run' },
    },
    1000,
  );

  const row = {
    answer_id: 'a-1',
    event_id: kept.eventID,
    choice: 'reject' as const,
    answered_at_ms: 900,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});

test('it drops an answer whose words are erased, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const subject = { type: 'rules.answer', id: 'a-1' };

  await ctx.append(
    { kind: 'rules.answer-kept', subject, clear: { choice: 'approve', answeredAtMs: 900 } },
    1000,
  );

  await ctx.erase({ subject });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});
