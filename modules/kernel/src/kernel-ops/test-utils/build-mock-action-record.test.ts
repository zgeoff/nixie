import { expect, test } from 'bun:test';
import { buildMockActionRecord } from './build-mock-action-record.ts';

test('it builds a done record and takes overrides', () => {
  const record: unknown = buildMockActionRecord({ operation: 'notes.remove' });

  expect(record).toStrictEqual({
    id: 'a-1',
    shortID: 'a1234',
    operation: 'notes.remove',
    account: null,
    actorID: 'assistant',
    cause: [],
    atMs: 0,
    rulings: [],
    reads: [],
    sources: [],
    result: 'done',
    sends: [],
    journal: null,
  });
});
