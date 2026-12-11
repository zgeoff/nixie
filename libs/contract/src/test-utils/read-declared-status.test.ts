import { expect, test } from 'bun:test';
import { oc } from '@orpc/contract';
import { readDeclaredStatus } from './read-declared-status';

test('it returns the status of a code the procedure declares', () => {
  const procedure = oc.errors({ NOT_READY: { message: 'The bed is not dug yet' } });

  expect(readDeclaredStatus(procedure, 'NOT_READY')).toBe(409);
});

test('it returns nothing for a code the procedure does not declare', () => {
  const procedure = oc.errors({ NOT_READY: { message: 'The bed is not dug yet' } });

  expect(readDeclaredStatus(procedure, 'FILE_FORGOTTEN')).toBeUndefined();
});
