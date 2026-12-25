import { z } from 'zod';

export const indexLeftOutOutput = z.object({ topics: z.int(), items: z.int() });

export type IndexLeftOut = z.infer<typeof indexLeftOutOutput>;
