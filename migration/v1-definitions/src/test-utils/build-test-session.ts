import type { ActionResult } from '@heynixie/kernel';
import type { ConversionResult, ConversionSession } from '@heynixie/v1-import/extension';

export interface TestSessionCapabilities {
  readonly owner: {
    readonly actUnchecked: (operation: string, input: unknown) => Promise<ActionResult>;
  };
  readonly assistant: {
    readonly actUnchecked: (operation: string, input: unknown) => Promise<ActionResult>;
  };
}

// A conversion session over a test host's capabilities, as the import's conversion window hands
// one over: each act runs the real operation under the host's policy.
export function buildTestSession(capabilities: TestSessionCapabilities): ConversionSession {
  return {
    act: async (role, operation, input) => {
      const result = await capabilities[role].actUnchecked(operation, input);

      return toConversionResult(result);
    },
  };
}

function toConversionResult(result: ActionResult): ConversionResult {
  if (result.kind === 'done') {
    return { kind: 'done', value: result.value };
  }

  if (result.kind === 'asked') {
    return { kind: 'asked', questionShortID: result.shortID };
  }

  const detail = JSON.stringify(result);

  return result.kind === 'refused' || result.kind === 'denied'
    ? { kind: result.kind, detail }
    : { kind: 'invalid', detail };
}
