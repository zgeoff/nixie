import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { ENTRY_SUBJECT_TYPE, GROUP_SUBJECT_TYPE } from '../constants.ts';
import { vaultInputs } from '../entry/vault-inputs.ts';

const entryID = field
  .id(ENTRY_SUBJECT_TYPE)
  .describe('The ID of the account, such as acc_7k2d. vault_list gives it.');

const submit = z
  .string()
  .min(1)
  .max(200)
  .describe('The control that submits the form, such as E7, as the view names it.');

const passwordRules = z
  .strictObject({
    maxLength: z
      .int()
      .exactOptional()
      .describe('The most characters that the site takes, from 8 to 64.'),
    symbols: z.boolean().exactOptional().describe('false when the site takes no symbols.'),
  })
  .describe('What the site says about its passwords. Leave it out for 24 characters with symbols.');

const groupID = field.id(GROUP_SUBJECT_TYPE);

// The inputs of what the assistant does on a page. viewType is what the browser calls a view, so that a
// short ID of one works here too.
export function buildFillInputs(viewType: string) {
  const viewID = z
    .string()
    .min(1)
    .max(200)
    .meta({ field: 'id', subjectType: viewType })
    .describe(
      'The ID of the view that shows the page, such as vue_3k9a, as reading the page gave it.',
    );

  return {
    inspect: z.strictObject({
      viewID,
      kind: z
        .enum(['password', 'card'])
        .describe('"password" for a form that signs in or up, and "card" for a checkout.'),
      savePage: z
        .boolean()
        .exactOptional()
        .describe('true also keeps a copy of the page, for a person to take apart later.'),
    }),
    signIn: z.strictObject({ viewID, entryID, submit }),
    signUp: z.strictObject({
      viewID,
      submit,
      label: vaultInputs.label.describe(
        'What to call the account in the vault, such as "Tide shop".',
      ),
      username: vaultInputs.username.describe(
        'The email address or the username to sign up with. Your mailbox address is the usual one.',
      ),
      passwordRules: passwordRules.exactOptional(),
      groupID: groupID
        .exactOptional()
        .describe(
          'The ID of the group to keep the account in, as vault_list gives it. Leave it out for the default one.',
        ),
    }),
    changePassword: z.strictObject({
      viewID,
      entryID,
      submit,
      passwordRules: passwordRules.exactOptional(),
    }),
    addSite: z.strictObject({
      viewID,
      entryID,
      submit: submit
        .describe(
          'The control that submits the password form, such as E7. Leave it out when adding the page itself or when its password forms all post to one site.',
        )
        .exactOptional(),
    }),
  };
}

export type FillInputs = ReturnType<typeof buildFillInputs>;

export type PasswordRules = z.infer<typeof passwordRules>;
