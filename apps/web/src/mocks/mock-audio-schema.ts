import { audioLimits } from '@heynixie/contract';
import { z } from 'zod';

export const mockAudioSchema = z.object({
  mediaType: z.enum(audioLimits.mediaTypes),
  bytes: z.int().nonnegative(),
  durationSeconds: z.int().nonnegative(),
  name: z.string().optional(),
});
