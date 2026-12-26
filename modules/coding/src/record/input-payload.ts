import { z } from 'zod';

// The text of a steer or a message.
export const inputPayload = z.object({ text: z.string() });
