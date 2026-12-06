import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';

const stuckSchema = z.array(
  z.strictObject({
    kind: z.string().describe('what the forget removes, such as note or moment'),
    id: z.string().nullable().describe('its short ID, null when it has none'),
    openMinutes: wholeNumber().describe('whole minutes since the forget started'),
  }),
);

export const stuckForgetsOutput = z.strictObject({
  stuck: stuckSchema,
});

export const stuckForgetsResults = { stuck: 'owner_data' } as const;

export const erasureNotStartedMessage =
  'nixie has not started its forgets yet; try again in a moment';
