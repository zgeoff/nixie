import { z } from 'zod';

const contact = z.object({ origin: z.string(), within: z.string().nullable() });

// The places an event keeps. An event that an older nixie wrote kept none, and reads with none. A list
// that can't be read names nothing, because an approval with no list covers every place.
export const STORED_CONTACTS = z
  .union([z.literal('any'), z.array(contact), z.unknown().transform((): [] => [])])
  .optional();
