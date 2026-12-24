import { z } from 'zod';

export const subjectList = z.array(z.object({ type: z.string(), id: z.string() }));
