import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { CallsSettings, CallsTables, SpeechService } from '../types.ts';

// Far above what any call costs, so a slip such as 8 for 0.08 still fits and 800 is refused.
const MOST_DOLLARS = 100;
const line = z.string().trim().min(1).max(500);

export const CALLS_VALUES = z.object({
  model: z
    .string()
    .trim()
    .regex(/^[\w.:-]{1,100}$/u, "use the model's ID, such as speaker-2")
    .describe('The ID of the model that speaks, as its service names it.'),
  voice: z.string().describe('The voice it speaks with.'),
  dollarsPerMinute: z
    .number()
    .positive()
    .max(MOST_DOLLARS)
    .nullable()
    .describe('What a minute of a call costs. No call starts while it is null.'),
  doNotDisturb: z.boolean().describe('Whether every ring is refused.'),
  ringsInQuietHours: z.boolean().describe('Whether a ring may come in the quiet hours.'),
  ringSeconds: z.int().min(10).max(120).describe('How long a ring waits for an answer.'),
  ringsPerHour: z.int().min(1).max(20).describe('How often the assistant may ring in an hour.'),
  reconnectLine: line.describe('What the call says when it comes back from a drop.'),
  allowanceLine: line.describe('What the call says when its allowance is used up.'),
});

export function buildCallsSettings(speech: SpeechService): CallsSettings {
  return settingsFor<CallsTables>()({
    owner: 'calls',
    type: 'settings',
    schema: CALLS_VALUES,
    defaults: {
      model: speech.defaults.model,
      voice: speech.voices[0] ?? '',
      dollarsPerMinute: null,
      doNotDisturb: false,
      ringsInQuietHours: false,
      ringSeconds: 45,
      ringsPerHour: 3,
      reconnectLine: 'I dropped out for a second.',
      allowanceLine: 'The calls budget is used up for now, so I need to end this call.',
    },
  });
}
