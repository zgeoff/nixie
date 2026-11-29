import { z } from 'zod';

export const placeEntrySchema = z.object({
  placeID: z.string(),
  shortID: z.string(),
  kind: z.enum(['site', 'address', 'mail_domain', 'phone', 'handle', 'raw']),

  // the key in the text that an add reads: `*.host` covers subdomains, `@domain` names a mail domain
  key: z.string(),
  subdomains: z.boolean(),
  trust: z.enum(['blocked', 'known', 'read', 'act', 'self']),
  name: z.string().nullable(),
  addedBy: z.enum(['you', 'proposal', 'card', 'seed', 'nixie_own']),
  lastUsedAt: z.date().nullable(),
});
