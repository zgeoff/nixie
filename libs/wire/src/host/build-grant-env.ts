import { brokerPlaceholder } from './broker-placeholder';
import type { AuthHeader } from './credential-variables';
import { credentialVariables } from './credential-variables';

export function buildGrantEnv(header: AuthHeader): Record<string, string> {
  return { [credentialVariables[header]]: brokerPlaceholder };
}
