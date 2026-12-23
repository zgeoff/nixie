import { z } from 'zod';

// The done value of an operation whose output means a file.
export const servedFileSchema = z.object({
  name: z.string(),
  mediaType: z.string(),
  base64: z.string(),
});
