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

// The fields of vault.add, which the passkey check binds to as well
export const vaultAddFieldsSchema = z.object({
  kind: z.enum(['password', 'card']),
  label: labelSchema,
  origins: z.array(originSchema).min(1).max(20),
  username: z.string().min(1).max(320).nullable(),
  secret: z.object({ password: passwordSchema }),

  // the name of an existing group; the default group when left out
  group: vaultGroupNameSchema.optional(),

  // an account you share, which the assistant never rotates or resets
  isAssistantOwned: z.boolean(),
});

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
