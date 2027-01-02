import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { ListenerValues, RecordingsSettings, RecordingsTables } from '../types.ts';

// Far above what any listener costs, so a slip such as 8250 for 0.00825 is refused.
const MOST_DOLLARS = 100;

export const LISTENER_VALUES = z.object({
  connectionID: z
    .string()
    .min(1)
    .nullable()
    .describe('The model account permitted to listen, or null to clear the choice.'),
  model: z
    .string()
    .trim()
    .regex(/^[\w.:-]{1,100}$/u, "use the model's ID, such as listener-2")
    .describe("The ID of the model that listens, as the listener's service names it."),
  dollarsPerSecond: z
    .number()
    .nonnegative()
    .max(MOST_DOLLARS)
    .describe('What a second of a recording costs at most.'),
  dollarsPerQuestion: z
    .number()
    .nonnegative()
    .max(MOST_DOLLARS)
    .describe('What a question costs at most, beside the seconds of its recording.'),
});

export function buildRecordingsSettings(defaults: ListenerValues): RecordingsSettings {
  return settingsFor<RecordingsTables>()({
    owner: 'recordings',
    type: 'settings',
    schema: LISTENER_VALUES,
    defaults: { ...defaults },
  });
}
