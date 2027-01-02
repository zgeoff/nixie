import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { CallsSettings, CallsTables, Speaker } from '../types.ts';

const MOST_DOLLARS = 1000;
const line = z.string().trim().min(1).max(500);

export const CALLS_VALUES = z.object({
  connectionID: z
    .string()
    .min(1)
    .describe('The account ID from models_read. Allow live speech separately before calling.')
    .exactOptional(),
  model: z
    .string()
    .trim()
    .regex(/^[\w.:-]{1,100}$/u, "use the model's ID, such as speaker-2")
    .describe('The ID of the model that speaks, as its service names it.'),
  voice: z.string().describe('The voice it speaks with.'),
  dollarsPerMinute: z
    .number()
    .nonnegative()
    .max(MOST_DOLLARS)
    .nullable()
    .describe('What a minute of a call costs. The cost of a call is unknown while it is null.'),
  doNotDisturb: z.boolean().describe('Whether every ring is refused.'),
  ringSeconds: z.int().min(10).max(120).describe('How long a ring waits for an answer.'),
  reconnectLine: line.describe('What the call says when it comes back from a drop.'),
});

export function buildCallsSettings(speech: Speaker): CallsSettings {
  return settingsFor<CallsTables>()({
    owner: 'calls',
    type: 'settings',
    schema: CALLS_VALUES,
    defaults: {
      model: speech.defaults.model,
      voice: speech.voices[0] ?? '',
      dollarsPerMinute: null,
      doNotDisturb: false,
      ringSeconds: 45,
      reconnectLine: 'I dropped out for a second.',
    },
  });
}
