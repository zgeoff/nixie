import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { ENTRY_SUBJECT_TYPE, GROUP_SUBJECT_TYPE } from '../constants.ts';

const site = z
  .string()
  .max(2048)
  .refine(isSecureOrigin, 'write each site as https:// and its host, with nothing after it');

const password = z.string().min(1).max(1024).describe('The password to save.');
const groupID = field.id(GROUP_SUBJECT_TYPE).describe('The ID of the vault group.');
const entryID = field.id(ENTRY_SUBJECT_TYPE).describe('The ID of the vault entry.');

// A field of the other kind of entry, which this kind refuses.
const none = z.never().exactOptional();
const label = z.string().min(1).max(200);
const username = z.string().min(1).max(320);

const passwordEntry = z.strictObject({
  kind: z.literal('password'),
  label,
  sites: z.array(site).min(1).max(20),
  username: username.nullable(),
  password,

  // Whether the assistant made the account, so that it may change the password.
  isAssistantOwned: z.boolean(),
  groupID: groupID.exactOptional(),
  number: none,
  expiry: none,
  code: none,
});

const cardEntry = z.strictObject({
  kind: z.literal('card'),
  label,
  number: z.string().min(1).max(64),
  expiry: z.string().min(1).max(16),
  code: z.string().min(1).max(16),
  groupID: groupID.exactOptional(),
  password: none,
});

export const vaultInputs = {
  label,
  username,
  add: z
    .strictObject({
      kind: z.enum(['password', 'card']).describe('Whether to save a login or a payment card.'),
      label: label.describe('The name to show for the entry.'),
      sites: passwordEntry.shape.sites
        .optional()
        .describe('For a login, the HTTPS sites that accept it.'),
      username: passwordEntry.shape.username
        .optional()
        .describe('For a login, its username, or null when it has none.'),
      password: password.optional().describe('For a login, the password to save.'),
      isAssistantOwned: passwordEntry.shape.isAssistantOwned
        .optional()
        .describe('For a login, whether you made the account.'),
      number: cardEntry.shape.number.optional().describe('For a payment card, its number.'),
      expiry: cardEntry.shape.expiry.optional().describe('For a payment card, its expiry.'),
      code: cardEntry.shape.code.optional().describe('For a payment card, its security code.'),
      groupID: z
        .string()
        .meta({ field: 'id', subjectType: GROUP_SUBJECT_TYPE })
        .exactOptional()
        .describe('The vault group to use. Leave it out for the default group.'),
    })
    .pipe(z.discriminatedUnion('kind', [passwordEntry, cardEntry])),
  edit: z
    .strictObject({
      entryID,
      groupID: groupID.exactOptional().describe('The group to move the entry to, if it changes.'),
      password: password.exactOptional().describe('The replacement password, if it changes.'),
    })
    .refine((input) => input.groupID !== undefined || input.password !== undefined, {
      error: 'give a groupID, a password or both',
    }),
  entry: z.strictObject({ entryID }),
  group: z.strictObject({ groupID }),
  groupName: z.strictObject({
    name: z
      .string()
      .regex(/^[a-z0-9-]{1,32}$/u, 'a group name is 1 to 32 lowercase letters, digits and hyphens')
      .describe('The new group name.'),
  }),
};

function isSecureOrigin(text: string): boolean {
  const url = URL.parse(text);

  return url !== null && url.protocol === 'https:' && url.origin === text;
}
