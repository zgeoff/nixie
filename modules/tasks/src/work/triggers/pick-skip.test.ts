import { expect, test } from 'bun:test';
import { pickSkip } from './pick-skip.ts';

test.each([
  { heldBy: 'cause', isRunning: false, isIdle: false, whileRunning: 'count', skip: 'held' },
  { heldBy: 'all', isRunning: false, isIdle: false, whileRunning: 'skip', skip: null },
  { heldBy: null, isRunning: true, isIdle: false, whileRunning: 'skip', skip: 'working' },
  { heldBy: null, isRunning: true, isIdle: false, whileRunning: 'count', skip: null },
  { heldBy: null, isRunning: true, isIdle: false, whileRunning: 'wait', skip: 'busy' },
  { heldBy: 'cause', isRunning: true, isIdle: false, whileRunning: 'wait', skip: 'held' },
  { heldBy: null, isRunning: false, isIdle: false, whileRunning: 'wait', skip: null },
  { heldBy: null, isRunning: false, isIdle: false, whileRunning: 'skip', skip: null },
  { heldBy: null, isRunning: true, isIdle: true, whileRunning: 'wait', skip: 'working' },
  { heldBy: null, isRunning: true, isIdle: true, whileRunning: 'count', skip: null },
  { heldBy: null, isRunning: true, isIdle: true, whileRunning: 'skip', skip: null },
  { heldBy: 'cause', isRunning: true, isIdle: true, whileRunning: 'skip', skip: 'held' },
] as const)(
  'it skips for $skip when held by $heldBy, running is $isRunning, idle is $isIdle and the wait says $whileRunning',
  (row) => {
    const { skip, ...facts } = row;

    expect(pickSkip(facts)).toBe(skip);
  },
);
