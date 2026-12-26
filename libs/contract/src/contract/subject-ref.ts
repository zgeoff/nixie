import { z } from 'zod';

export const subjectRef = z.object({ type: z.string(), id: z.string() });
