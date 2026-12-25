import { z } from 'zod';

// The name and brief of a session. One that nixie only found has no brief.
export const wordsPayload = z.object({ name: z.string(), brief: z.string().exactOptional() });
