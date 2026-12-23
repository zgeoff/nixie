import { scrubJSONObject } from '@heynixie/kernel';
import type { ScrubPayload } from '@heynixie/kernel';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { canHoldSecret } from './can-hold-secret.ts';

// Cuts the host's own secrets alone. A value the service keeps may read like a word that a feature
// stored, and an event that seals a value holds it on purpose.
export function makePayloadScrubber(alsoKnown: ReadonlySet<string>): ScrubPayload {
  const scrub = createSecretScrub(alsoKnown);

  return (event) =>
    canHoldSecret(event) ? event.payload : scrubJSONObject(event.payload, scrub.scrubText);
}
