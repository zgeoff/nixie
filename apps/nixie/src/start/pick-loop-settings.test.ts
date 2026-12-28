import { expect, test } from 'bun:test';
import { pickLoopSettings } from './pick-loop-settings.ts';

function setupTest() {
  return { zone: { NIXIE_OWNER_ZONE: 'UTC' } };
}

test('it changes nothing with no setting', () => {
  const ctx = setupTest();

  expect(pickLoopSettings(ctx.zone)).toStrictEqual({ kind: 'picked', loop: {} });
});

test('it passes on each loop setting', () => {
  const ctx = setupTest();

  const picked = pickLoopSettings({
    ...ctx.zone,
    NIXIE_COMPACTION_THRESHOLD: 0.9,
    NIXIE_COMPACTION_FAILURE_LIMIT: 4,
    NIXIE_COMPACTION_HEADS_UP: 0.6,
    NIXIE_COMPACTION_SUMMARY_TOKENS: 1500,
    NIXIE_COMPACTION_RECENT_TOKENS: 0,
    NIXIE_MODEL_CALLS_PER_TURN: 40,
    NIXIE_UNANSWERED_REQUESTS: 5,
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    loop: {
      compactionThreshold: 0.9,
      compactionFailureLimit: 4,
      headsUp: 0.6,
      summaryTokens: 1500,
      recentTokens: 0,
      maxRequestsPerTurn: 40,
      unansweredLimit: 5,
    },
  });
});

test.each([
  { threshold: 0.71, headsUp: {} },
  { threshold: 0.7, headsUp: { headsUp: 0.7 * (7 / 8) } },
  { threshold: 0.4, headsUp: { headsUp: 0.4 * (7 / 8) } },
])('it puts the heads-up below a threshold of $threshold', (row) => {
  const ctx = setupTest();
  const picked = pickLoopSettings({ ...ctx.zone, NIXIE_COMPACTION_THRESHOLD: row.threshold });

  expect(picked).toStrictEqual({
    kind: 'picked',
    loop: { compactionThreshold: row.threshold, ...row.headsUp },
  });
});

test('it refuses a heads-up that would come after the summary', () => {
  const ctx = setupTest();

  expect(pickLoopSettings({ ...ctx.zone, NIXIE_COMPACTION_HEADS_UP: 0.8 })).toStrictEqual({
    kind: 'invalid',
    issue: 'NIXIE_COMPACTION_HEADS_UP must be below NIXIE_COMPACTION_THRESHOLD, which is 0.8',
  });
});
