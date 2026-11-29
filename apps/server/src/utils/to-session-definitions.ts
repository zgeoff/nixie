import type { DefinitionsInForce } from '@heynixie/definitions';
import type { SessionDefinitions } from '@heynixie/sessions/runner';

export function toSessionDefinitions(inForce: DefinitionsInForce | null): SessionDefinitions {
  return {
    persona: inForce?.persona ?? '',
    prompts: inForce?.prompts ?? {},
    personaHash: inForce?.personaVersion ?? '',
    policyHash: inForce?.policyHash ?? '',
  };
}
