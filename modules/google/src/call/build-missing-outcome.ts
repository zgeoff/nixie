import type { ToolOutcome } from '@heynixie/tools/definition';
import { buildFailureOutcome } from './build-failure-outcome';

// What a direct read answers when Google no longer has the item it names: a refusal that retrying
// cannot change, with the sentence that says which item.
export function buildMissingOutcome(detail: string): ToolOutcome {
  return buildFailureOutcome({ code: 'refused', detail });
}
