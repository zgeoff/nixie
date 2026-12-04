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
    isAssistantOwned: z.boolean().default(false),
    origins: originsSchema,
    username: z.string().nullable().default(null),
    state: z.enum(['pending', 'ready', 'forgotten']).default('ready'),
    password: z.string(),
  }),
});

const groups = new Collection({
  schema: z.object({
    shortID: z.string(),
    name: z.string(),
    isDefault: z.boolean().default(false),
  }),
});

export const vaultStore = {
  entries,
  groups,
  reset: (): void => {
    entries.clear();
    groups.clear();
  },
};
