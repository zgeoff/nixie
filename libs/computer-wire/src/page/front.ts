import { z } from 'zod';

// The window in front as the saved view shows it.
export const expectedFront = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('browser'),
    tab: z.string(),
    page: z.number().int(),
    address: z.string(),
  }),
  z.strictObject({ kind: z.literal('terminal') }),
  z.strictObject({ kind: z.literal('other'), window: z.string() }),
]);

export const front = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('browser'),
    tab: z.string(),
    page: z.number().int(),
    address: z.string(),
    title: z.string(),

    // The row of the screen where the page begins. The tabs and the address bar are above it.
    pageTop: z.number().optional(),
  }),
  z.strictObject({ kind: z.literal('terminal') }),

  // window is the display's own ID for it, so two windows with one title stay apart. Both are empty
  // when no window is in front.
  z.strictObject({
    kind: z.literal('other'),
    window: z.string(),
    title: z.string(),

    // The page of a browser window that shows no tab, such as a popup.
    address: z.string().optional(),

    // Whether it is such a browser window, whose page the guest may not know. It takes no act.
    isBrowser: z.literal(true).optional(),
  }),
]);

export type Front = z.infer<typeof front>;
