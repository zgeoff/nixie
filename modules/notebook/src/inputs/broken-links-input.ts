import { z } from 'zod';

export const brokenLinksInput = z.strictObject({});

export type BrokenLinksInput = z.infer<typeof brokenLinksInput>;
