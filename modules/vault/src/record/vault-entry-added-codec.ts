import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

const originsSchema = z.array(z.string());

export const vaultEntryAddedCodec = defineRecordCodec(
  'vault.entry_added',
  z.object({
    entryID: z.string(),
    account: z.string(),
    kind: z.enum(['password', 'card']),
    groupID: z.string(),
    isAssistantOwned: z.boolean(),
    origins: originsSchema,
    username: z.string().nullable(),

    // the trusted place of the first origin's site, which a card entry has none of
    placeID: z.string().nullable().exactOptional(),

    // 'pending' for a sign-up's entry, which no sign-in has taken yet; a record without it is ready
    state: z.enum(['pending', 'ready']).exactOptional(),
    labelKeyID: z.string(),
    secretKeyID: z.string(),

    // a card entry's HMAC of its number. An older record also holds the card's payment frames, its
    // billing currency and the name of its spend budget, which nothing reads now.
    fingerprint: z.string().exactOptional(),
    frameOrigins: originsSchema.exactOptional(),
    currency: z.string().nullable().exactOptional(),
    budget: z.string().exactOptional(),
  }),
);
