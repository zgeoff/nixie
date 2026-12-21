import { expect, test } from 'bun:test';
import { isCauseHeld } from './is-cause-held.ts';

test.each([
  { held: null, runsWhileHeld: false, isHeld: false },
  { held: null, runsWhileHeld: true, isHeld: false },
  { held: { type: 'kernel.everything', id: 'everything' }, runsWhileHeld: false, isHeld: true },
  { held: { type: 'kernel.everything', id: 'everything' }, runsWhileHeld: true, isHeld: false },
  { held: { type: 'desk.run', id: 'run-1' }, runsWhileHeld: false, isHeld: true },
  { held: { type: 'desk.run', id: 'run-1' }, runsWhileHeld: true, isHeld: true },
])('it reads a cause held on $held with runsWhileHeld $runsWhileHeld as held: $isHeld', (row) => {
  expect(isCauseHeld(row.held, row.runsWhileHeld)).toBe(row.isHeld);
});
