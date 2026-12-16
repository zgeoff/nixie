import { expect, test } from 'bun:test';
import { buildRevisionChecksum } from './build-revision-checksum.ts';

test('it changes when a statement is added', () => {
  const before = buildRevisionChecksum({
    name: 'one',
    statements: ['CREATE TABLE alpha_one (id TEXT)'],
  });

  const after = buildRevisionChecksum({
    name: 'one',
    statements: ['CREATE TABLE alpha_one (id TEXT)', 'CREATE INDEX alpha_one_id ON alpha_one (id)'],
  });

  expect(after).not.toBe(before);
});

test('it tells apart statements that join to the same text', () => {
  const split = buildRevisionChecksum({ name: 'one', statements: ['SELECT 1', 'SELECT 2'] });
  const joined = buildRevisionChecksum({ name: 'one', statements: ['SELECT 1SELECT 2'] });

  expect(joined).not.toBe(split);
});
