import { z } from 'zod';
import type { PayloadRead } from '../core-tier/types.ts';
import type { JudgedImpact } from './types.ts';

const CONTACT = z.object({ origin: z.string(), within: z.string().nullable() });
const CONTACTS = z.union([z.literal('any'), z.array(CONTACT)]);

// The contacts an event keeps, or null for one that an older nixie wrote, which kept none, and once a
// forget erased them. A list that can't be read names nothing, because an approval with no list covers
// every place.
export function parseStoredContacts(read: PayloadRead): JudgedImpact['contacts'] | null {
  if (read.kind !== 'present' || read.payload['contacts'] === undefined) {
    return null;
  }

  return CONTACTS.safeParse(read.payload['contacts']).data ?? [];
}
