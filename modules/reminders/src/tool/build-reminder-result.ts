import type { JSONObject } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';

export function buildReminderResult(value: unknown): JSONObject {
  return parseJSONObject(JSON.stringify(value));
}
