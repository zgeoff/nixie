import type { VaultGuard } from '@heynixie/connectors/computer';
import type { ProviderResponse } from '@heynixie/connectors/connector';
import type { ToolOutcome } from '@heynixie/tools/definition';

// The outcome of a direct account tool with each vault secret in its result dotted out
export async function redactAccountOutcome(
  guard: VaultGuard,
  outcome: ToolOutcome,
): Promise<ToolOutcome> {
  return outcome.status === 'ok'
    ? { ...outcome, result: await guard.redactResult(outcome.result) }
    : outcome;
}

// The response of an approved account call with each vault secret in its result dotted out
export async function redactAccountResponse(
  guard: VaultGuard,
  response: ProviderResponse,
): Promise<ProviderResponse> {
  return response.kind === 'success'
    ? { ...response, result: await guard.redactResult(response.result) }
    : response;
}
