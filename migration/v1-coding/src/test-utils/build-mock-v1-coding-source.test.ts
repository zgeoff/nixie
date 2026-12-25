import { expect, test } from 'bun:test';
import { buildMockV1CodingRecord } from './build-mock-v1-coding-record.ts';
import { buildMockV1CodingSource } from './build-mock-v1-coding-source.ts';

test('it holds one joined session with the given task state and records', () => {
  const source = buildMockV1CodingSource({ taskState: 'closed' }, [
    buildMockV1CodingRecord({ sequence: 12, kind: 'task.closed' }),
  ]);

  expect(source).toMatchObject({
    bindings: [{ taskID: 'task-gate', origin: 'joined', taskState: 'closed' }],
    records: [{ sequence: 10 }, { sequence: 11 }, { sequence: 12, kind: 'task.closed' }],
  });
});
