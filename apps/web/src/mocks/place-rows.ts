import { faker } from '@faker-js/faker';
import { Collection } from '@msw/data';
import { z } from 'zod';

// One entry of the places directory as the device API lists it.
export const placeRows = new Collection({
  schema: z.object({
    addedBy: z.enum(['you', 'proposal', 'card', 'seed', 'nixie_own']).default('you'),
    key: z.string(),
    kind: z.enum(['site', 'address', 'mail_domain', 'phone', 'handle', 'raw']).default('site'),
    lastUsedAt: z.date().nullable().default(null),
    name: z.string().nullable().default(null),
    placeID: z.uuid().default(() => faker.string.uuid()),
    shortID: z.string().default(() => faker.string.alphanumeric({ length: 10, casing: 'lower' })),
    subdomains: z.boolean().default(false),
    trust: z.enum(['blocked', 'known', 'read', 'act', 'self']).default('known'),
  }),
});
