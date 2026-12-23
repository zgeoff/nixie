import { z } from 'zod';
import type { PayloadRead } from '../core-tier/types.ts';
import type { JudgedImpact } from './types.ts';

const CONTACT = z.object({ origin: z.string(), within: z.string().nullable() });
const CONTACTS = z.object({ contacts: z.union([z.literal('any'), z.array(CONTACT)]) });

// The contacts an event keeps, or null for one that an older nixie wrote, which kept none, and once a
// forget erased them.
export function parseStoredContacts(read: PayloadRead): JudgedImpact['contacts'] | null {
  return read.kind === 'present' ? (CONTACTS.safeParse(read.payload).data?.contacts ?? null) : null;
}
