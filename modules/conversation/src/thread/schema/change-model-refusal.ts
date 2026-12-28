import { z } from 'zod';

export const changeModelRefusal = z.object({ kind: z.enum(['not-found', 'unknown-model']) });
