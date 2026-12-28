import type { JsonObject } from '@heynixie/kernel';
import { isJsonObject } from '../json/is-json-object.ts';
import type { VersionRow } from '../types.ts';

// The feature's own clear fields that a version's event carried, as its row keeps them.
export function parseFeatureClear(row: VersionRow): JsonObject {
  const clear: unknown = JSON.parse(row.clear_json);

  return isJsonObject(clear) ? clear : {};
}
