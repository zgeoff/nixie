import { Collection } from '@msw/data';
import { z } from 'zod';

const originsSchema = z.array(z.string());

// The entries of the mock vault. The mock keeps the label and the password in the clear, which only
// a test reads.
const entries = new Collection({
  schema: z.object({
    account: z.string(),
    kind: z.enum(['password', 'card']).default('password'),
    label: z.string(),
    group: z.string(),
    isLocked: z.boolean().default(false),

    // the passkeys that hold a copy of the entry's secret key, while it is locked
    copies: z.number().default(1),
    isAssistantOwned: z.boolean().default(false),
    origins: originsSchema,
    username: z.string().nullable().default(null),
    state: z.enum(['pending', 'ready', 'forgotten']).default('ready'),

    // a card's secret is the JSON of its number, expiry and code
    password: z.string(),
    currency: z.string().nullable().default(null),
    frameOrigins: originsSchema.default([]),

    // a card's monthly budget in dollars, such as 65.00
    monthlyBudget: z.string().nullable().default(null),
  }),
});

const groups = new Collection({
  schema: z.object({
    shortID: z.string(),
    name: z.string(),
    isDefault: z.boolean().default(false),
  }),
});

// The backup state of the keys that the newest lock or unlock destroyed. The collection is empty
// until one of them runs, as the server's list answers with no backup state until a key is destroyed.
const backups = new Collection({
  schema: z.object({
    state: z.enum(['pending', 'complete']),
  }),
});

export const vaultStore = {
  entries,
  groups,
  backups,
  reset: (): void => {
    entries.clear();
    groups.clear();
    backups.clear();
  },
};
