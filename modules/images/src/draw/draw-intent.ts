import { z } from 'zod';
import { IMAGE_SIZES } from '../constants.ts';

const sentPicture = z.object({ imageID: z.string(), fileID: z.string() });

// What a queued draw keeps, so a change of the settings while it waits changes neither its model nor
// its price.
export const drawIntent = z.object({
  // the action's ID, under which the draw was charged
  chargeKey: z.string(),
  prompt: z.string(),
  size: z.enum(IMAGE_SIZES),
  profile: z.string(),
  provider: z.string(),
  model: z.string(),
  keyRef: z.string(),

  // needsPadding: the provider doesn't draw at the source's own size
  source: sentPicture.extend({ needsPadding: z.boolean() }).nullable(),
  references: z.array(sentPicture),
  hasPhoto: z.boolean(),
});

export type DrawIntent = z.infer<typeof drawIntent>;
