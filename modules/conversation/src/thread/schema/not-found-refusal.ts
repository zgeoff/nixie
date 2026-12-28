import { z } from 'zod';

export const notFoundRefusal = z.object({ kind: z.literal('not-found') });
