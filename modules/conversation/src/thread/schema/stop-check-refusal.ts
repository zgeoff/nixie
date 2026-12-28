import { z } from 'zod';

export const stopCheckRefusal = z.object({ kind: z.enum(['not-found', 'stale']) });
