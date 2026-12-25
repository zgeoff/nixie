import { z } from 'zod';

// One piece of work beside tasks, such as a coding session. Its feature owns the shape.
export const workRow = z.record(z.string(), z.json());

export type WorkRow = z.infer<typeof workRow>;
