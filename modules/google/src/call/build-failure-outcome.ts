import type { ConnectorFailure, ToolOutcome } from '@heynixie/tools/definition';

export function buildFailureOutcome(failure: ConnectorFailure): ToolOutcome {
  return { status: 'error', message: failure.detail ?? failure.code, failure };
}
