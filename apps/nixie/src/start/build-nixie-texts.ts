import { createTexts } from '@heynixie/texts';
import { createTwilioTexts } from '@heynixie/texts-twilio';

const POLL_EVERY_MS = 20_000;

// How long after your yes a text may still go.
const SEND_WITHIN_MS = 24 * 60 * 60 * 1000;

// The texts of the assistant's own number, which lives at Twilio.
export function buildNixieTexts() {
  return createTexts({
    provider: createTwilioTexts({ origin: 'https://api.twilio.com' }),
    pollEveryMs: POLL_EVERY_MS,
    sendWithinMs: SEND_WITHIN_MS,
  });
}
