import { z } from 'zod';

export const vaultGroupNameSchema = z
  .string()
  .regex(/^[a-z0-9-]{1,32}$/u, 'a group name is 1 to 32 lowercase letters, digits and hyphens');

const accountSchema = z.string().min(1).max(100);

// An origin is the scheme and host of a site, with no path, so a fill goes to exactly one site.
const originSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine(isHTTPSOrigin, 'an origin is https://host with no path, query or user name');

const labelSchema = z.string().min(1).max(200);
const passwordSchema = z.string().min(1).max(1024);
const groupFieldSchema = vaultGroupNameSchema.optional();

const vaultPasswordAddSchema = z.object({
  kind: z.literal('password'),
  label: labelSchema,
  origins: z.array(originSchema).min(1).max(20),
  username: z.string().min(1).max(320).nullable(),
  secret: z.object({ password: passwordSchema }),

  // the name of an existing group; the default group when left out
  group: groupFieldSchema,

  // an account you share, which the assistant never rotates or resets
  isAssistantOwned: z.boolean(),
});

// The fields that a card once took and no longer takes. The bank's limit on the card replaced its
// budget, its currency and its payment frames, and a request that still sends one is refused, so a
// client that expects a budget never adds a card with none.
const removedCardFields = ['currency', 'frameOrigins', 'monthlyBudget'];

const removedCardFieldMessage =
  'a card takes no currency, payment frames or monthly budget; the bank’s limit on the card caps the spending';

// A card has no origins, no username and no password, as the card entries of the vault say. The vault
// refuses it while nixie has no wallet.
const vaultCardAddSchema = z
  .looseObject({
    kind: z.literal('card'),
    label: labelSchema,
    secret: z.object({
      number: z.string().min(1).max(64),
      expiry: z.string().min(1).max(16),
      code: z.string().min(1).max(16),
    }),
    group: groupFieldSchema,
  })
  .refine((fields) => !hasRemovedCardField(fields), { message: removedCardFieldMessage });

// The fields of vault.add, which the passkey check binds to as well
export const vaultAddFieldsSchema = z.discriminatedUnion('kind', [
  vaultPasswordAddSchema,
  vaultCardAddSchema,
]);

export const vaultUpdateFieldsSchema = z
  .object({
    account: accountSchema,
    group: vaultGroupNameSchema.optional(),
    secret: z.object({ password: passwordSchema }).optional(),
  })
  .refine((fields) => fields.group !== undefined || fields.secret !== undefined, {
    message: 'an update changes the group, the secret or both',
  });

// What a passkey tap binds to. The client sends the request it is about to make, and the server
// binds the tap to a digest of it in which each secret field is replaced by a keyed hash.
export const vaultWriteRequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), fields: vaultAddFieldsSchema }),
  z.object({ op: z.literal('update'), fields: vaultUpdateFieldsSchema }),
  z.object({ op: z.literal('forget'), account: accountSchema }),
  z.object({ op: z.literal('group_add'), name: vaultGroupNameSchema }),
  z.object({ op: z.literal('group_remove'), name: vaultGroupNameSchema }),
  z.object({ op: z.literal('group_set_default'), name: vaultGroupNameSchema }),
]);

export type VaultWriteRequest = z.output<typeof vaultWriteRequestSchema>;

export const vaultAccountSchema = accountSchema;

function isHTTPSOrigin(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }

  const url = new URL(value);

  return url.protocol === 'https:' && url.origin === value;
}

function hasRemovedCardField(fields: Readonly<Record<string, unknown>>): boolean {
  return removedCardFields.some((field) => field in fields);
}
