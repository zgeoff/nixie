import type { V1TaskRow } from '../types';

// A delegated v1 task that ended, with the given fields in place.
export function buildMockV1TaskRow(fields: Partial<V1TaskRow> = {}): V1TaskRow {
  return {
    task_id: 'errand',
    is_conversation: 0,
    state: 'done',
    definition_id: null,
    definition_hash: null,
    created_sequence: 2,
    read_cursor: 0,
    started_by: 'conversation',
    ...fields,
  };
}
