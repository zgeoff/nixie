import { z } from 'zod';
import { LAYOUT_LIMITS, PAGE_ERROR_CHARS } from '../constants.ts';

const side = z.int().min(1).max(20_000);
const shortID = z.string().min(1).max(64);
const inputKey = z.string().max(64);
const url = z.string().min(1).max(2000);

// The handlers that a page in a frame has registered.
const handler = z.enum(['onInputsChanged', 'onMessage', 'onData']);

const view = z.object({
  viewID: shortID,
  shownID: shortID,
  inputKey,
  handlers: z.array(handler).max(3),
});

// What a page that draws a screen, or any other page of a signed-in browser, tells nixie.
export const pageMessage = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('size'),
    width: side,
    height: side,
    pixelRatio: z.number().positive().max(16),
    theme: z.enum(['light', 'dark']),
    zone: z.string().max(64),

    // whether the area is that of a drawn screen, and not of any other page
    isDrawn: z.boolean(),
  }),

  // Every page now open in a frame, each time something of it changes, and again before it is
  // forgotten.
  z.object({ kind: z.literal('views'), views: z.array(view).max(LAYOUT_LIMITS.regions) }),
  z.object({
    kind: z.literal('error'),
    shownID: shortID,

    // the revision that the page runs, which may be one from before a publish
    revision: z.int(),
    message: z.string().max(PAGE_ERROR_CHARS),
  }),
  z.object({ kind: z.literal('read-data'), readID: shortID, shownID: shortID, url }),
]);

export type PageMessage = z.infer<typeof pageMessage>;
