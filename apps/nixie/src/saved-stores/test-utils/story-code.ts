import { z } from 'zod';

// The answer that gives a code to sign a device in with.
export const storyCode = z.object({ kind: z.literal('issued'), code: z.string() });
