import type { V1NotebookRecord } from '../types';

// The plain payload of a v1 record as a keyed object; undefined for a missing record or another shape.
export function parseRecordPayload(
  record: V1NotebookRecord | undefined,
): Record<string, unknown> | undefined {
  if (record === undefined) {
    return undefined;
  }

  const parsed: unknown = JSON.parse(record.payload);

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }

  return Object.fromEntries(Object.entries(parsed));
}
