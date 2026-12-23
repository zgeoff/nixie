import { expect, test } from 'bun:test';
import { buildMigrateRefusal } from './build-migrate-refusal.ts';

test('it says a newer release wrote a store that is ahead', () => {
  const refusal = buildMigrateRefusal({
    kind: 'refused',
    reason: 'database-ahead',
    owner: 'garden',
    detail: 'a newer release wrote this store',
  });

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'newer-store',
    detail: 'a newer release wrote this store',
  });
});

test('it names the owner and the cause of any other refusal', () => {
  const refusal = buildMigrateRefusal({
    kind: 'refused',
    reason: 'revision-failed',
    owner: 'garden',
    detail: 'the disk is full',
  });

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'migrate',
    detail: 'garden revision-failed: the disk is full',
  });
});
