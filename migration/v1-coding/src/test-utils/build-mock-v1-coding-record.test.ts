import { expect, test } from 'bun:test';
import { buildMockV1CodingRecord } from './build-mock-v1-coding-record.ts';

test('it builds a sealed record when it is given sealed fields', () => {
  expect(
    buildMockV1CodingRecord({ sequence: 6, kind: 'task.created', fields: { name: 'Gate' } }),
  ).toStrictEqual({
    sequence: 6,
    atMs: 6000,
    kind: 'task.created',
    thread: 'task-gate',
    payload: {},
    fields: { name: 'Gate' },
    isSealed: true,
  });
});
