import { refuseComputer } from '@heynixie/connectors/computer';
import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult } from '@heynixie/tools/definition';

// A refusal that changed nothing: the code and a sentence that says what to do next
export function refusePay(code: string, message: string, fields: JSONObject = {}): DirectResult {
  return refuseComputer(code, message, fields);
}
