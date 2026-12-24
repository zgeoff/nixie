import { z } from 'zod';

// A tool that a server lists and nixie can't offer.
export const leftOutToolSchema = z.object({
  // The server's own name for it, cut to a length that fits a page.
  name: z.string(),

  // In nixie's own words.
  reason: z.string(),
});
