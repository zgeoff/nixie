import { deploymentReference } from '@heynixie/credentials';
import { z } from 'zod';

export const defaultRingSeconds = 45;

// The voice section. A config without it turns calls off. The price per minute, the voice and the
// fixed lines live in the `voice/` files of the definitions.
export const voiceConfigSchema = z.strictObject({
  provider: z.literal('gpt-live'),

  // the secrets entry that holds the speech provider's key
  credential: deploymentReference,

  // true lets a ring through the quiet hours
  ring_in_quiet_hours: z.boolean().default(false),

  // an unanswered ring ends as missed after this many seconds
  ring_seconds: z.int().positive().default(defaultRingSeconds),
});

export type VoiceConfig = z.infer<typeof voiceConfigSchema>;
