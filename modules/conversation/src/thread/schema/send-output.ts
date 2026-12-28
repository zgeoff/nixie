import { z } from 'zod';

export const sendOutput = z.object({ threadID: z.string(), messageID: z.string() });
