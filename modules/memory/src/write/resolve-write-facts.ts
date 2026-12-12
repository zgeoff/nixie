import type { JSONObject } from '@heynixie/log/records';
import type { RuleSource } from '@heynixie/policy/rules';
import type { PolicyFactsResolution } from '@heynixie/tools/definition';
import { isWriteRefusal } from '../utils/error/is-write-refusal';

export interface WriteFacts {
  readonly args: JSONObject;

  // absent, the step's sources stand
  readonly sources?: readonly RuleSource[];
}

// A refusal, such as an unknown item, reads as the tool's usual invalid-call error.
export async function resolveWriteFacts(
  read: () => Promise<WriteFacts>,
): Promise<PolicyFactsResolution> {
  try {
    return { status: 'ok', ...(await read()) };
  } catch (error) {
    if (isWriteRefusal(error)) {
      return { status: 'error', message: error.message };
    }

    throw error;
  }
}
