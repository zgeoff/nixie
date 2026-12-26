import type { ImportedPin, V1MemoryRecord } from '../types.ts';

// Each item's memory.pinned records, in order. A retire unpinned the item in v1 without a record;
// v2's retire leaves the pin, so the importer reads the pin state from these records alone and
// verify checks it against v1's items.
export function collectPins(
  records: readonly V1MemoryRecord[],
): ReadonlyMap<string, readonly ImportedPin[]> {
  const pins = new Map<string, ImportedPin[]>();

  for (const record of records) {
    if (record.kind !== 'memory.pinned') {
      continue;
    }

    const payload: unknown = JSON.parse(record.payload);

    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('itemID' in payload) ||
      !('isPinned' in payload) ||
      typeof payload.itemID !== 'string' ||
      typeof payload.isPinned !== 'boolean'
    ) {
      throw new Error(`v1 record ${String(record.sequence)} is not a memory.pinned record`);
    }

    pins.set(payload.itemID, [
      ...(pins.get(payload.itemID) ?? []),
      { sequence: record.sequence, atMs: record.recorded_at, isPinned: payload.isPinned },
    ]);
  }

  return pins;
}
