import { expect, test } from 'bun:test';
import { buildStartStatus } from './build-start-status';

test.each([
  [
    { kind: 'first' } as const,
    'first',
    'Start: a new session. Earlier history is in the event log.',
  ],
  [
    { kind: 'compaction' } as const,
    'compaction',
    'You wrote the summary below before compaction. Earlier history is in the event log.',
  ],
  [
    { kind: 'rebuild', reason: 'lost', lostSessionID: 'a-lost-session' } as const,
    'rebuild:lost',
    'Your context was rebuilt. Earlier history is in the event log.',
  ],
  [
    { kind: 'rebuild', reason: 'forget', lostSessionID: null } as const,
    'rebuild:forget',
    'Your context was rebuilt after a forget. Earlier history is in the event log.',
  ],
  [
    { kind: 'rebuild', reason: 'overflow', lostSessionID: null } as const,
    'rebuild:overflow',
    "Your context was rebuilt because the last request overflowed the model's window, so it holds no tool result of this turn. Earlier history is in the event log.",
  ],
  [
    { kind: 'rebuild', reason: 'persona', lostSessionID: 'an-earlier-session' } as const,
    'rebuild:persona',
    'Start: a rebuild, because the persona changed after the earlier session opened. Earlier history is in the event log.',
  ],
])('it reads the start %o as %s', async (start, value, text) => {
  const line = await buildStartStatus().read({
    start,
    openedAt: new Date('2026-10-14T11:50:00Z'),
    times: { defaultZone: 'UTC', now: new Date('2026-10-14T11:50:00Z') },
    model: 'claude-test-1',
  });

  expect(line).toStrictEqual({ value, text });
});
