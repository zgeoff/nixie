import { expect, test } from 'bun:test';
import { makeCanRunLocked } from './make-can-run-locked.ts';

test.each([
  ['devices.read-lock', 'by-user', true],
  ['devices.sign-out', 'by-user', true],
  ['devices.lock', 'idle', true],
  ['garden.hang-up', 'idle', true],
  ['garden.hang-up', 'by-user', false],
  ['garden.sow', 'idle', false],
  ['devices.set-auto-lock', 'idle', false],
  ['devices.list', 'idle', false],
] as const)('it answers for %s while the browser is locked %s: %p', (operation, lockedBy, can) => {
  const canRunLocked = makeCanRunLocked(['garden.hang-up']);

  expect(canRunLocked(operation, lockedBy)).toBe(can);
});
