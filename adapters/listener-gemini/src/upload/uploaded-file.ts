import { z } from 'zod';

// The name goes into the path of a request, so it can lead to no other one.
export const UPLOADED_FILE = z.object({
  name: z.string().regex(/^files\/[\w-]{1,100}$/u),
  uri: z.string().min(1),
  state: z.string().optional(),
});
