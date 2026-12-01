import { z } from 'zod';

const audioRefusedDataSchema = z.object({
  position: z.int().nonnegative().nullable(),
  reason: z.enum(['too_many', 'too_large', 'too_long', 'unsupported_type']),
});

export const audioRefusedError = {
  message: 'An audio file is too large, too long, of a type nixie does not take, or one too many',
  status: 422,
  data: audioRefusedDataSchema,
};
