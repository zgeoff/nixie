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

    // the entry key sealed to the lock public key, for an entry that any passkey with a lock copy
    // opens, and the same key in the clear, which the mock checks an answer against
    sealedEntryKey: z.string().nullable().default(null),
    entryKey: z.string().nullable().default(null),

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

// The vault's lock key pair, in at most one row: the public key, the vault salt and the private key
// as the web client wrapped it under the recovery code. The mock never holds the private key.
const lockKeys = new Collection({
  schema: z.object({ publicKey: z.string(), salt: z.string(), recoveryCopy: z.string() }),
});

// The lock private key as the web client wrapped it for one passkey
const lockCopies = new Collection({
  schema: z.object({ credentialID: z.string(), wrapped: z.string() }),
});

// The entry that an approval or a held action opens, by its proposal ID or its action ID, so a
// challenge for its answer carries what opens that entry
const lockedChecks = new Collection({
  schema: z.object({ target: z.string(), account: z.string() }),
});

export const vaultStore = {
  entries,
  groups,
  backups,
  lockKeys,
  lockCopies,
  lockedChecks,
  reset: (): void => {
    lockedChecks.clear();
    entries.clear();
    groups.clear();
    backups.clear();
    lockKeys.clear();
    lockCopies.clear();
  },
};
