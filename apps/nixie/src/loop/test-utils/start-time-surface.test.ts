import { expect, test } from 'bun:test';
import { startTimeSurface } from './start-time-surface.ts';

test.each([
  [
    'that the clocks skip',
    '2027-10-03T02:30',
    "This call did not run, because its input doesn't fit:\n- when.match.at is skipped when clocks change in Australia/Sydney; pick another time.",
  ],
  [
    'that the clocks pass twice',
    '2027-04-04T02:30',
    "This call did not run, because its input doesn't fit:\n- when.match.at happens twice when clocks change in Australia/Sydney; add the UTC offset you mean.",
  ],
])('it refuses to wait for a time %s, and keeps nothing', async (_name, at, words) => {
  const ctx = await startTimeSurface();

  const outcome = await ctx.useTool('chores_create', {
    brief: 'Water.',
    when: { on: 'time.at', match: { at } },
  });

  const chores = await ctx.readChores();

  expect({ kind: outcome.kind, text: outcome.text, chores }).toStrictEqual({
    kind: 'invalid',
    text: words,
    chores: [],
  });
});

test('it takes a schedule, and skips a time by the short ID of its wait', async () => {
  const ctx = await startTimeSurface();

  const created = await ctx.useTool('chores_create', {
    brief: 'Water.',
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    },
  });

  const triggerID = await ctx.readWaitShortID();
  const skipped = await ctx.useTool('triggers_skip', { triggerID });

  expect({ created: created.kind, skipped: skipped.kind, text: skipped.text }).toStrictEqual({
    created: 'done',
    skipped: 'done',
    text: '{"skippedAt":"2027-01-02T09:00:00+11:00 (Saturday)","nextAt":["2027-01-03T09:00:00+11:00 (Sunday)","2027-01-04T09:00:00+11:00 (Monday)","2027-01-05T09:00:00+11:00 (Tuesday)"]}',
  });
});

test('it takes a time written in the zone', async () => {
  const ctx = await startTimeSurface();

  const created = await ctx.useTool('chores_create', {
    brief: 'Water.',
    when: { on: 'time.at', match: { at: '2027-10-03T09:00' } },
  });

  const match = await ctx.readMatch();

  expect({ kind: created.kind, match }).toStrictEqual({
    kind: 'done',
    match: { at: Date.parse('2027-10-02T22:00Z') },
  });
});
