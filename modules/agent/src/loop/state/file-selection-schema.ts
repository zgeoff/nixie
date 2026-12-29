import { z } from 'zod';

const unread = z.enum(['missing', 'damaged', 'unreadable']);
const unshownReason = z.enum([...unread.options, 'too-big']);
const oversized = z.enum(['message', 'result']);

const fact = z.object({
  fileID: z.string(),
  shortID: z.string().nullable(),
  gone: unread.nullable(),
});

const unshown = z.object({ place: z.string(), reason: unshownReason });

const notice = z.object({
  requestID: z.string().nullable(),
  anchorID: z.string(),
  leftOut: z.number(),
  oversized: oversized.nullable(),
});

// What a request's start keeps of the files that the request showed.
export const FILE_SELECTION_SCHEMA = z.object({
  seesPictures: z.boolean(),
  facts: z.array(fact),
  unshown: z.array(unshown),
  notices: z.array(notice),
});
