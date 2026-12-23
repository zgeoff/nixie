import { expect, test } from 'bun:test';
import { pickRunEnd } from './pick-run-end.ts';

test.each([
  { outcome: 'finished', meter: null, openQuestions: 0, waiting: 0, waits: 0, end: 'done' },
  { outcome: 'finished', meter: 'turns', openQuestions: 0, waiting: 0, waits: 0, end: 'done' },
  { outcome: 'finished', meter: null, openQuestions: 1, waiting: 0, waits: 0, end: 'goes-on' },
  { outcome: 'finished', meter: null, openQuestions: 0, waiting: 1, waits: 0, end: 'goes-on' },
  { outcome: 'finished', meter: null, openQuestions: 0, waiting: 0, waits: 1, end: 'goes-on' },
  { outcome: 'finished', meter: 'dollars', openQuestions: 1, waiting: 0, waits: 0, end: 'held' },
  { outcome: 'interrupted', meter: null, openQuestions: 0, waiting: 0, waits: 0, end: 'goes-on' },
  { outcome: 'limit', meter: 'turns', openQuestions: 0, waiting: 0, waits: 0, end: 'held' },
  { outcome: 'limit', meter: null, openQuestions: 0, waiting: 0, waits: 0, end: 'cut' },
  { outcome: 'failed', meter: null, openQuestions: 0, waiting: 0, waits: 0, end: 'failed' },
] as const)(
  'it reads a turn that $outcome with limit $meter, $openQuestions questions, $waiting messages and $waits waits as $end',
  (row) => {
    const { end, ...facts } = row;

    expect(pickRunEnd(facts)).toBe(end);
  },
);
