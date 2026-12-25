import type { JsonObject } from '@heynixie/events';
import type { V1PlaceRecord } from '../types.ts';

// What a record of a place says that isn't its address, its number, its handle or its name.
const KEPT_KEYS: ReadonlySet<string> = new Set([
  'placeID',
  'contactID',
  'shortID',
  'kind',
  'trust',
  'mark',
  'addedBy',
  'subdomains',
  'callID',
  'tool',
]);

// What the history keeps of a record whose place doesn't come in, because no forget of a place could
// reach its words. Null for a record that holds none, which stays as it is.
export function buildLeftOutPayload(record: V1PlaceRecord): JsonObject | null {
  const entries = Object.entries(record.payload);
  const sealed = Object.entries(record.fields ?? {});

  if (![...entries, ...sealed].some(([key, value]) => !KEPT_KEYS.has(key) && value !== null)) {
    return null;
  }

  const kept: Record<string, string | boolean> = {};

  for (const [key, value] of entries) {
    if (KEPT_KEYS.has(key) && (typeof value === 'string' || typeof value === 'boolean')) {
      kept[key] = value;
    }
  }

  return { ...kept, isTextLeftOut: true };
}
