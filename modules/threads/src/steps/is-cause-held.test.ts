import { expect, test } from 'bun:test';
import { isCauseHeld } from './is-cause-held.ts';

test.each([
  { name: 'nothing', held: null, runsWhileHeld: false, isHeld: false },
  { name: 'nothing', held: null, runsWhileHeld: true, isHeld: false },
  {
    name: 'all of nixie',
    held: { subject: { type: 'kernel.everything', id: 'everything' }, scope: 'all' as const },
    runsWhileHeld: false,
    isHeld: true,
  },
  {
    name: 'all of nixie',
    held: { subject: { type: 'kernel.everything', id: 'everything' }, scope: 'all' as const },
    runsWhileHeld: true,
    isHeld: false,
  },
  {
    name: 'a subject of the cause',
    held: { subject: { type: 'desk.run', id: 'run-1' }, scope: 'cause' as const },
    runsWhileHeld: false,
    isHeld: true,
  },
  {
    name: 'a subject of the cause',
    held: { subject: { type: 'desk.run', id: 'run-1' }, scope: 'cause' as const },
    runsWhileHeld: true,
    isHeld: true,
  },
])('it reads a cause held on $name with runsWhileHeld $runsWhileHeld as held: $isHeld', (row) => {
  expect(isCauseHeld(row.held, row.runsWhileHeld)).toBe(row.isHeld);
});
