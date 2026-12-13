import { z } from 'zod';
import type { VoiceDefinitions } from '../types';

const defaultNeedsApprovalLine = "That needs your approval. I've put it on your screen.";

// A stored section may lack the approval line, so it takes the default one.
export const voiceDefinitionsSchema = z.object({
  provider: z.enum(['grok-voice', 'gpt-live']).exactOptional(),
  model: z.string().min(1).exactOptional(),
  voice: z.string().min(1),
  holdAfterMs: z.int().positive(),
  pricePerMinuteMicros: z.int().positive().nullable(),
  lines: z.object({
    holding: z.string().min(1),
    reconnect: z.string().min(1),
    couldntFinish: z.string().min(1),
    needsApproval: z.string().min(1).default(defaultNeedsApprovalLine),
    budget: z.string().min(1),
  }),
});

// What a deployment gets from the files it has not written. It holds no price, so a call refuses
// until `voice/voice.yaml` sets one.
export const defaultVoiceDefinitions: VoiceDefinitions = {
  voice: 'marin',
  holdAfterMs: 1500,
  pricePerMinuteMicros: null,
  lines: {
    holding: 'One moment.',
    reconnect: 'I dropped out for a second.',
    couldntFinish: "I couldn't finish that one.",
    needsApproval: defaultNeedsApprovalLine,
    budget: 'The calls budget is used up for now, so I need to end this call.',
  },
};
