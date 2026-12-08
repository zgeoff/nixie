import type { ProviderResponse } from '@heynixie/connectors/connector';
import { redactSecretsInObject } from '@heynixie/vault';

// dots out the card's number and code from what the model and the action's record read
export function redactResponse(
  response: ProviderResponse,
  held: readonly string[],
): ProviderResponse {
  if (response.kind === 'success') {
    return { ...response, result: redactSecretsInObject(response.result, held) };
  }

  const redacted = redactSecretsInObject({ reason: response.reason }, held)['reason'];

  return { ...response, reason: typeof redacted === 'string' ? redacted : '' };
}
