import { expect, test } from 'bun:test';
import { pickRunEnd } from './pick-run-end.ts';

test.each([
  { outcome: 'finished', waits: {}, end: 'done' },
  { outcome: 'finished', waits: { openQuestions: 1 }, end: 'goes-on' },
  { outcome: 'finished', waits: { openAsks: 1 }, end: 'goes-on' },
  { outcome: 'finished', waits: { waiting: 1 }, end: 'goes-on' },
  { outcome: 'finished', waits: { ownWaits: 1 }, end: 'goes-on' },
  { outcome: 'interrupted', waits: {}, end: 'goes-on' },
  { outcome: 'limit', waits: {}, end: 'cut' },
  { outcome: 'limit', waits: { openAsks: 1 }, end: 'cut' },
  { outcome: 'failed', waits: { openAsks: 1 }, end: 'failed' },
] as const)('it reads a turn that $outcome with $waits open as $end', (row) => {
  const end = pickRunEnd({
    outcome: row.outcome,
    openQuestions: 0,
    openAsks: 0,
    waiting: 0,
    ownWaits: 0,
    ...row.waits,
  });

  expect(end).toBe(row.end);
});
