import { expect, test } from 'bun:test';
import { pickRunEnd } from './pick-run-end.ts';

test.each([
  { outcome: 'finished', meter: null, waits: {}, end: 'done' },
  { outcome: 'finished', meter: 'turns', waits: {}, end: 'reported-held' },
  { outcome: 'finished', meter: null, waits: { openQuestions: 1 }, end: 'goes-on' },
  { outcome: 'finished', meter: null, waits: { openAsks: 1 }, end: 'goes-on' },
  { outcome: 'finished', meter: null, waits: { openStarted: 1 }, end: 'goes-on' },
  { outcome: 'finished', meter: null, waits: { waiting: 1 }, end: 'goes-on' },
  { outcome: 'finished', meter: null, waits: { ownWaits: 1 }, end: 'goes-on' },
  { outcome: 'finished', meter: 'dollars', waits: { openAsks: 1 }, end: 'held' },
  { outcome: 'interrupted', meter: null, waits: {}, end: 'goes-on' },
  { outcome: 'limit', meter: 'turns', waits: {}, end: 'held' },
  { outcome: 'limit', meter: null, waits: {}, end: 'cut' },
  { outcome: 'failed', meter: null, waits: { openAsks: 1 }, end: 'failed' },
] as const)('it reads a turn that $outcome with limit $meter and $waits open as $end', (row) => {
  const end = pickRunEnd({
    outcome: row.outcome,
    meter: row.meter,
    openQuestions: 0,
    openAsks: 0,
    openStarted: 0,
    waiting: 0,
    ownWaits: 0,
    ...row.waits,
  });

  expect(end).toBe(row.end);
});
