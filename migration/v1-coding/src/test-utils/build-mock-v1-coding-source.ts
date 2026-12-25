import type { V1Binding, V1CodingRecord, V1CodingSource } from '../types.ts';

// A v1 with one coding task, task-gate, at work with the session gate that it joined, unless the
// overrides say otherwise. Sequences 10 and 11 made the task and bound the session.
export function buildMockV1CodingSource(
  binding: Partial<V1Binding> = {},
  records: readonly V1CodingRecord[] = [],
): V1CodingSource {
  return {
    bindings: [
      {
        taskID: 'task-gate',
        adapter: 'yard',
        sessionID: 'gate',
        origin: 'joined',
        fromCursor: '3',
        unboundAtMs: null,
        taskState: 'waiting',
        readCursor: 1000,
        wasStopped: false,
        ...binding,
      },
    ],
    names: [],
    startCursorCount: 0,
    cursors: new Map(),
    records: [
      {
        sequence: 10,
        atMs: 10_000,
        kind: 'task.created',
        thread: 'task-gate',
        payload: {},
        fields: { name: 'Fix the gate' },
        isSealed: true,
      },
      {
        sequence: 11,
        atMs: 11_000,
        kind: 'coding.session_bound',
        thread: 'task-gate',
        payload: { actionID: null, wake: ['ended'], state: 'running' },
        fields: null,
        isSealed: false,
      },
      ...records,
    ],
  };
}
