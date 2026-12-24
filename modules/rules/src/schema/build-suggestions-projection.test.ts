import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { buildSuggestionsMigration } from './build-suggestions-migration.ts';
import { buildSuggestionsProjection } from './build-suggestions-projection.ts';
import type { RulesTables } from './rules-tables.ts';

function setupTest() {
  return createProjectionStore({
    owner: buildOwner<RulesTables>('rules', [buildSuggestionsMigration()]),
    projection: buildSuggestionsProjection(),
    readRows: (db) => db.selectFrom('rules_suggestions').selectAll().execute(),
  });
}

test('it keeps how a suggestion ended once a forget erases what it holds, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const subject = { type: 'rules.suggestion', id: 's-1' };

  const made = await ctx.append(
    {
      kind: 'rules.suggestion-made',
      subject,
      clear: { answerIDs: ['a-1', 'a-2'] },
      payload: { body: { name: 'desk.run' } },
    },
    1000,
  );

  await ctx.append(
    {
      kind: 'rules.suggestion-ended',
      subject,
      clear: { ended: 'expired', endedAtMs: 1500 },
    },
    2000,
  );

  await ctx.erase({ subject });

  const row = {
    suggestion_id: 's-1',
    event_id: made.eventID,
    answer_ids: '["a-1","a-2"]',
    ended: 'expired' as const,
    ended_at_ms: 1500,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});
