import { expect, test } from 'bun:test';
import { pickSkip } from './pick-skip.ts';

test.each([
  { heldBy: 'cause', isRunning: false, whileRunning: 'count', skip: 'held' },
  { heldBy: 'all', isRunning: false, whileRunning: 'skip', skip: null },
  { heldBy: null, isRunning: true, whileRunning: 'skip', skip: 'working' },
  { heldBy: null, isRunning: true, whileRunning: 'count', skip: null },
  { heldBy: null, isRunning: true, whileRunning: 'wait', skip: 'busy' },
  { heldBy: 'cause', isRunning: true, whileRunning: 'wait', skip: 'held' },
  { heldBy: null, isRunning: false, whileRunning: 'wait', skip: null },
  { heldBy: null, isRunning: false, whileRunning: 'skip', skip: null },
] as const)(
  'it skips for $skip when held by $heldBy, running is $isRunning and the wait says $whileRunning',
  (row) => {
    const { skip, ...facts } = row;

    expect(pickSkip(facts)).toBe(skip);
  },
);
