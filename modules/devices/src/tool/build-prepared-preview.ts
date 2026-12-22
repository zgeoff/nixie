import type { JSONObject } from '@heynixie/log/records';
import type { Prepared } from '@heynixie/tools/definition';

export function buildPreparedPreview(input: JSONObject): Prepared {
  return input['save'] === true
    ? { destinations: [], effects: ['read', 'write'] }
    : { destinations: [] };
}
