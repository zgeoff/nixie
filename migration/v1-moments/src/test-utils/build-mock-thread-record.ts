import type { V1ThreadRecord } from '../types.ts';

// A v1 record on the conversation thread with no words, one second after the one before it.
export function buildMockThreadRecord(
  overrides: Partial<V1ThreadRecord> & Pick<V1ThreadRecord, 'sequence' | 'kind'>,
): V1ThreadRecord {
  return {
    atMs: overrides.sequence * 1000,
    thread: 'conversation',
    payload: {},
    content: { kind: 'open', fields: {} },
    messageSeq: null,
    parent: null,
    callSequence: null,
    ...overrides,
  };
}
