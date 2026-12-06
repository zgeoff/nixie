import { boundedText } from '@heynixie/tools/definition';
import { z } from 'zod';
import { connectionInput } from '../call/connection-input';
import { pickReplyExpiry } from './pick-reply-expiry';

// An address that a send writes into a header: printable ASCII only, with an ASCII host.
const gmailAddressPattern = "^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+$";
const maxBodyChars = 100_000;

// A header line holds 998 characters at most, and `Subject: ` takes 9 of them
const maxSubjectChars = 989;
const maxAddresses = 20;
const maxFiles = 10;
const addressSchema = z.string().regex(new RegExp(gmailAddressPattern, 'u'));
const replyWakePattern = '^(off|[1-9][0-9]{0,6}(ms|s|m|h|d))$';

const bodyFields = {
  replyWake: z
    .string()
    .regex(new RegExp(replyWakePattern, 'u'))
    .refine((text) => pickReplyExpiry(text, 0).status === 'ok', {
      message: 'BAD_DURATION: replyWake is off, or a duration from 1m to 3650d',
    })
    .exactOptional(),
  text: z.string().min(1).max(maxBodyChars),
  html: z.string().max(maxBodyChars).nullable().exactOptional(),
  files: z.array(z.string()).max(maxFiles).exactOptional(),
  connection: z.string().exactOptional(),

  // Which parts the user changed on the card. The approval adds it to the queued arguments, and the
  // input schema the model reads leaves it out.
  edited: z.strictObject({ subject: z.boolean(), text: z.boolean() }).exactOptional(),
};

const newMailFields = {
  to: z.array(addressSchema).min(1),
  cc: z.array(addressSchema).exactOptional(),
  bcc: z.array(addressSchema).exactOptional(),
  subject: z.string().min(1).max(maxSubjectChars),
  ...bodyFields,
};

export const sendArgumentsSchema = z
  .strictObject(newMailFields)
  .refine(hasFewAddresses, { message: 'a mail takes up to 20 addresses in all' });

interface AddressLists {
  readonly to: readonly string[];
  readonly cc?: readonly string[];
  readonly bcc?: readonly string[];
}

function hasFewAddresses(mail: AddressLists): boolean {
  return mail.to.length + (mail.cc?.length ?? 0) + (mail.bcc?.length ?? 0) <= maxAddresses;
}

export const replyArgumentsSchema = z.strictObject({
  message: z.string(),
  replyAll: z.boolean().exactOptional(),
  ...bodyFields,
});

// `digest` is the fingerprint of the draft that the endpoint added before the decision; the model
// never passes it.
export const sendDraftArgumentsSchema = z.strictObject({
  draft: z.string(),
  digest: z.string(),
  connection: z.string().exactOptional(),
});

function buildAddressList(description: string) {
  return z
    .array(z.string().regex(new RegExp(gmailAddressPattern, 'u')))
    .max(maxAddresses)
    .describe(description);
}

const bodyProperties = {
  replyWake: z
    .string()
    .regex(new RegExp(replyWakePattern, 'u'))
    .exactOptional()
    .describe(
      'How long a reply in this thread wakes you, from 1m to 3650d, such as 2d, or off ' +
        'for none. Leave it out for the length the deployment sets.',
    ),
  text: boundedText({ minLength: 1, maxLength: maxBodyChars }).describe(
    'The plain text of the mail, up to 100,000 characters.',
  ),
  html: boundedText({ maxLength: maxBodyChars })
    .nullable()
    .exactOptional()
    .describe(
      'An HTML version of the same mail, sent beside the text, such as "<p>Hi Sam</p>". ' +
        'Leave it out to send plain text only.',
    ),
  files: z
    .array(z.string())
    .max(maxFiles)
    .exactOptional()
    .describe(
      'IDs of files to attach, up to 10 and 25 MiB in all, from the files list of a ' +
        'code.run or computer.export_file result in this conversation, such as ' +
        '["k3v9q2m7xa"]. Leave it out to attach none.',
    ),
  connection: connectionInput
    .exactOptional()
    .describe(
      'The ID of the Google account to send from, such as g4h7k2m9qa. Leave it out when you ' +
        'can use only one account, or when a message or draft ID you pass already starts with it.',
    ),
};

const { replyWake: _replyWake, ...draftBodyProperties } = bodyProperties;

const newMailProperties = {
  to: buildAddressList(
    'The addresses to send to, such as ["sam@example.org"]. Write each as a bare address, ' +
      'with no name, and up to 20 addresses in to, cc and bcc together.',
  ).min(1),
  cc: buildAddressList(
    'The addresses to copy, as bare addresses. Leave it out to copy no one.',
  ).exactOptional(),
  bcc: buildAddressList(
    'The addresses to copy without the others seeing them, as bare addresses. Leave it out ' +
      'for none.',
  ).exactOptional(),
  subject: boundedText({ minLength: 1, maxLength: maxSubjectChars }).describe(
    'The subject line, up to 989 characters, such as "Saturday plans".',
  ),
};

// What the user wrote on the card: each part is null when the user left it as it was, and the
// subject of an edited reply is the thread's, because the thread sets it. The whole field is null
// when the user changed nothing.
export const editedOutput = z
  .strictObject({ subject: z.string().nullable(), text: z.string().nullable() })
  .nullable();

export const newMailInputSchema = z.strictObject({ ...newMailProperties, ...bodyProperties });

// A draft sends nothing, so it has no reply rule to set.
export const draftInputSchema = z.strictObject({ ...newMailProperties, ...draftBodyProperties });

export const replyInputSchema = z.strictObject({
  message: z
    .string()
    .describe(
      'The ID of the message to answer, as gmail.search or gmail.read shows it, such as ' +
        'g4h7k2m9qa.18c2f9e7a1b3d4c5.',
    ),
  replyAll: z
    .boolean()
    .exactOptional()
    .describe(
      "true also answers the message's other To and Cc addresses. Leave it out to " +
        'answer only its sender, or its Reply-To.',
    ),
  ...bodyProperties,
});

export const sendDraftInputSchema = z.strictObject({
  draft: z
    .string()
    .describe(
      'The ID of the draft, as the result of gmail.draft gives it, such as ' +
        'g4h7k2m9qa.r-5823190462.',
    ),
  connection: connectionInput.exactOptional(),
});
