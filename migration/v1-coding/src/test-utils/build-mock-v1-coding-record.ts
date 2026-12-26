import type { V1CodingRecord } from '../types.ts';

// A v1 record on the thread of task-gate, a second after the one before it, with no sealed part
// unless the overrides give one.
export function buildMockV1CodingRecord(
  overrides: Partial<V1CodingRecord> & Pick<V1CodingRecord, 'sequence' | 'kind'>,
): V1CodingRecord {
  return {
    atMs: overrides.sequence * 1000,
    thread: 'task-gate',
    payload: {},
    fields: null,
    isSealed: overrides.fields !== undefined && overrides.fields !== null,
    ...overrides,
  };
}
