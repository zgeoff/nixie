import { z } from 'zod';

const ids = z.array(z.string());
const address = z.object({ email: z.string() });
const flags = z.record(z.string(), z.boolean());

// The mail server's own trace header, which names the address that a mail was delivered to.
export const DELIVERED_TO = 'header:X-Delivered-To:asText:all';
const addresses = z.array(address);

const email = z.object({
  id: z.string(),
  blobId: z.string(),
  receivedAt: z.string(),
  size: z.int().min(0),
  mailboxIds: flags,
  to: addresses.nullish(),
  cc: addresses.nullish(),
  from: addresses.nullish(),
  subject: z.string().nullish(),
  messageId: ids.nullish(),
  [DELIVERED_TO]: ids.nullish(),
});

export type Email = z.output<typeof email>;

const methodResponse = z.tuple([z.string(), z.record(z.string(), z.unknown()), z.string()]);
const mailbox = z.object({ id: z.string(), role: z.string().nullish() });
const identity = z.object({ id: z.string(), email: z.string() });
const emailPlace = z.object({ mailboxIds: flags });
const emailName = z.object({ id: z.string(), messageId: ids.nullish() });
const made = z.record(z.string(), z.object({ id: z.string() }));
const setError = z.object({ type: z.string(), existingId: z.string().nullish() });

// The parts of Fastmail's JMAP answers that nixie reads, as RFC 8620 and RFC 8621 give them.
export const JMAP_SCHEMAS = {
  session: z.object({
    apiUrl: z.string(),
    downloadUrl: z.string(),
    uploadUrl: z.string(),
    primaryAccounts: z.record(z.string(), z.string()),
  }),
  answer: z.object({ methodResponses: z.array(methodResponse).min(1) }),
  error: z.object({ type: z.string() }),
  mailboxes: z.object({ list: z.array(mailbox) }),
  identities: z.object({ list: z.array(identity) }),
  emailState: z.object({ state: z.string() }),
  emailChanges: z.object({
    newState: z.string(),
    hasMoreChanges: z.boolean(),
    created: ids,
    updated: ids,
  }),
  emails: z.object({ list: z.array(email) }),
  emailPlaces: z.object({ list: z.array(emailPlace) }),
  emailNames: z.object({ list: z.array(emailName) }),
  found: z.object({ ids }),
  upload: z.object({ blobId: z.string() }),
  created: z.object({
    created: made.nullish(),
    notCreated: z.record(z.string(), setError).nullish(),
  }),
};
