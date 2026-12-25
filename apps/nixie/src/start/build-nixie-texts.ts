import { createTexts } from '@heynixie/texts';
import { createTwilioTexts } from '@heynixie/texts-twilio';
import type { TextsSettings } from './pick-texts-settings.ts';

// The texts of the assistant's own number, which lives at Twilio.
export function buildNixieTexts(settings: TextsSettings) {
  return createTexts({
    provider: createTwilioTexts({ origin: settings.providerURL }),
    pollIntervalMs: settings.pollIntervalMs,
  });
}
