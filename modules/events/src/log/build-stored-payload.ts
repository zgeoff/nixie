import type { JsonObject } from '../types.ts';
import { isJsonObject } from './find-draft-issue.ts';

// The payload as the log stores it and a rebuild reads it back, so a projection sees the same
// values live as in a rebuild: JSON turns -0 into 0 and drops nothing else from a checked payload.
export function buildStoredPayload(payload: JsonObject): JsonObject {
  // A deep clone would keep -0, so the payload goes through the same JSON text the log stores.
  const text = JSON.stringify(payload);
  const stored: unknown = JSON.parse(text);

  if (!isJsonObject(stored)) {
    throw new TypeError('a payload stopped being a JSON object when stored');
  }

  return stored;
}
