import { z } from 'zod';
import { connectionInput } from '../call/connection-input';
import { pickReplyExpiry } from './pick-reply-expiry';

// An address that a send writes into a header: printable ASCII only, with an ASCII host.
const gmailAddressPattern = "^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+$";
const maxBodyChars = 100_000;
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

  // Set when the user edited the mail on its card. The approval adds it to the queued arguments,
  // and the input schema the model reads leaves it out.
  edited: z.literal(true).exactOptional(),
};

const newMailFields = {
  to: z.array(addressSchema).min(1),
  cc: z.array(addressSchema).exactOptional(),
  bcc: z.array(addressSchema).exactOptional(),
  subject: z.string().min(1).max(998),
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

const addressesSchema = {
  type: 'array',
  items: { type: 'string', pattern: gmailAddressPattern },
  maxItems: maxAddresses,
} as const;

const bodyProperties = {
  replyWake: {
    type: 'string',
    pattern: replyWakePattern,
    description:
      'How long a reply in this thread wakes you, from 1m to 3650d, such as 2d, or off for ' +
      'none. Leave it out for the length the deployment sets.',
  },
  text: {
    type: 'string',
    minLength: 1,
    maxLength: maxBodyChars,
    description: 'The plain text of the mail, up to 100,000 characters.',
  },
  html: {
    type: ['string', 'null'],
    maxLength: maxBodyChars,
    description:
      'An HTML version of the same mail, sent beside the text, such as "<p>Hi Sam</p>". Leave ' +
      'it out to send plain text only.',
  },
  files: {
    type: 'array',
    items: { type: 'string' },
    maxItems: maxFiles,
    description:
      'IDs of files to attach, up to 10 and 25 MiB in all, from the files list of a code.run ' +
      'or computer.export_file result in this conversation, such as ["k3v9q2m7xa"]. Leave it ' +
      'out to attach none.',
  },
  connection: {
    ...connectionInput,
    description:
      'The ID of the Google account to send from, such as g4h7k2m9qa. Leave it out when you ' +
      'can use only one account, or when a message or draft ID you pass already starts with it.',
  },
} as const;

const { replyWake: _replyWake, ...draftBodyProperties } = bodyProperties;

const newMailProperties = {
  to: {
    ...addressesSchema,
    minItems: 1,
    description:
      'The addresses to send to, such as ["sam@example.org"]. Write each as a bare address, ' +
      'with no name, and up to 20 addresses in to, cc and bcc together.',
  },
  cc: {
    ...addressesSchema,
    description: 'The addresses to copy, as bare addresses. Leave it out to copy no one.',
  },
  bcc: {
    ...addressesSchema,
    description:
      'The addresses to copy without the others seeing them, as bare addresses. Leave it out ' +
      'for none.',
  },
  subject: {
    type: 'string',
    minLength: 1,
    maxLength: 998,
    description: 'The subject line, such as "Saturday plans".',
  },
} as const;

// What the user wrote on the card, when they edited the mail
export const editedOutput = {
  type: ['object', 'null'],
  properties: { subject: { type: ['string', 'null'] }, text: { type: 'string' } },
  required: ['subject', 'text'],
  additionalProperties: false,
} as const;

export const newMailInputSchema = {
  type: 'object',
  properties: { ...newMailProperties, ...bodyProperties },
  required: ['to', 'subject', 'text'],
  additionalProperties: false,
} as const;

// A draft sends nothing, so it has no reply rule to set.
export const draftInputSchema = {
  type: 'object',
  properties: { ...newMailProperties, ...draftBodyProperties },
  required: ['to', 'subject', 'text'],
  additionalProperties: false,
} as const;

export const replyInputSchema = {
  type: 'object',
  properties: {
    message: {
      type: 'string',
      description:
        'The ID of the message to answer, as gmail.search or gmail.read shows it, such as ' +
        'g4h7k2m9qa.18c2f9e7a1b3d4c5.',
    },
    replyAll: {
      type: 'boolean',
      description:
        "true also answers the message's other To and Cc addresses. Leave it out to answer " +
        'only its sender, or its Reply-To.',
    },
    ...bodyProperties,
  },
  required: ['message', 'text'],
  additionalProperties: false,
} as const;

export const sendDraftInputSchema = {
  type: 'object',
  properties: {
    draft: {
      type: 'string',
      description:
        'The ID of the draft, as the result of gmail.draft gives it, such as ' +
        'g4h7k2m9qa.r-5823190462.',
    },
    connection: connectionInput,
  },
  required: ['draft'],
  additionalProperties: false,
} as const;
