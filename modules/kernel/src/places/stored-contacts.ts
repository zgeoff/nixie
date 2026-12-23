import { z } from 'zod';

const contact = z.object({ origin: z.string(), within: z.string().nullable() });

// The places an event keeps, or any place at all.
export const STORED_CONTACTS = z.union([z.literal('any'), z.array(contact)]);
