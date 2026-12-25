import { z } from 'zod';

// A control as the saved view shows it. The guest refuses an act on one that now reads differently.
export const expectedControl = z.strictObject({
  role: z.string(),
  name: z.string(),

  // Where a link leads.
  address: z.string().nullable(),

  // Whether the view took it for a plain link, which the guest then follows and never presses.
  isPlainLink: z.boolean(),

  // the address of the page or the frame that holds it
  frame: z.string(),

  // the page's own address, which a script can change with no new document
  pageAddress: z.string(),
});
