import { geminiAudioAPI } from '@heynixie/audio-gemini';
import { listenConfigSchema } from '@heynixie/connectors/listen';
import { z } from 'zod';

// The listen section of the config, with the price of a call held to the least the adapter reserves
// for one: a lower price makes the budgets count less than Gemini bills.
export const listenSectionSchema = listenConfigSchema.extend({
  price_micros_per_call: z.number().int().min(geminiAudioAPI.callMicros).optional(),
});
