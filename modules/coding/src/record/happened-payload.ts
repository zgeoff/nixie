import { z } from 'zod';

// What the session said, or null for a change of state with no words.
export const happenedPayload = z.object({ text: z.string().nullable() });
