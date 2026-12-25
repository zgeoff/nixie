import { z } from 'zod';

// The first message to the program. The body follows as a message of its own, byte for byte.
export const pageHeadSchema = z.strictObject({
  contentType: z.string(),
  url: z.string().nullable(),
  maxTextBytes: z.int().positive(),
});

export type PageHead = z.infer<typeof pageHeadSchema>;
