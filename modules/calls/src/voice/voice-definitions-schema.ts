import { z } from 'zod';
import type { VoiceDefinitions } from '../types';

export const voiceDefinitionsSchema = z.object({
  provider: z.literal('grok-voice').exactOptional(),
  model: z.string().min(1).exactOptional(),
  voice: z.string().min(1),
  pricePerMinuteMicros: z.int().positive().nullable(),
  lines: z.object({
    reconnect: z.string().min(1),
    budget: z.string().min(1),
  }),
});

// What a deployment gets from the files it has not written. It holds no price, so a call refuses
// until `voice/voice.yaml` sets one.
export const defaultVoiceDefinitions: VoiceDefinitions = {
  voice: 'eve',
  pricePerMinuteMicros: null,
  lines: {
    reconnect: 'I dropped out for a second.',
    budget: 'The calls budget is used up for now, so I need to end this call.',
  },
};
