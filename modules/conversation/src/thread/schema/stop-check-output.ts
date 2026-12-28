import { z } from 'zod';

export const stopCheckOutput = z.object({ threadID: z.string() });
