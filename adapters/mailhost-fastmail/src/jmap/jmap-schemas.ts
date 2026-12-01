import { z } from 'zod';

const idList = z.array(z.string());
const accounts = z.record(z.string(), z.string());
const methodResponse = z.tuple([z.string(), z.record(z.string(), z.unknown()), z.string()]);
const mailbox = z.object({ id: z.string(), role: z.string().nullable() });
const address = z.object({ email: z.string() });

const email = z.object({
  id: z.string(),
  blobId: z.string(),
  receivedAt: z.string(),
  size: z.int().min(0),
  mailboxIds: z.record(z.string(), z.boolean()),
  to: z.array(address).nullish(),
  cc: z.array(address).nullish(),
  from: z.array(address).nullish(),
  subject: z.string().nullish(),
  messageId: z.array(z.string()).nullish(),
  'header:X-Delivered-To:asText:all': z.array(z.string()).nullish(),
});

const mailboxIDs = z.record(z.string(), z.boolean());
const messageIDs = z.array(z.string()).nullish();
const sentEmail = z.object({ id: z.string(), messageId: messageIDs });
const update = z.record(z.string(), z.unknown().nullable());
const identity = z.object({ id: z.string(), email: z.string() });
const created = z.record(z.string(), z.object({ id: z.string() }));

const notCreated = z.record(
  z.string(),
  z.object({ type: z.string(), existingId: z.string().nullish() }),
);

// The parts of Fastmail's JMAP answers that the adapter reads.
export const jmapSchemas = {
  session: z.object({
    state: z.string(),
    apiUrl: z.url({ protocol: /^https$/u }),
    downloadUrl: z.string(),
    uploadUrl: z.string(),
    primaryAccounts: accounts,
  }),
  methodResponses: z.object({
    methodResponses: z.array(methodResponse),
    sessionState: z.string(),
  }),
  errorArguments: z.object({ type: z.string() }),
  mailboxGet: z.object({ list: z.array(mailbox) }),
  emailState: z.object({ state: z.string() }),
  emailChanges: z.object({
    newState: z.string(),
    hasMoreChanges: z.boolean(),
    created: idList,
    updated: idList,
  }),
  emailGet: z.object({ list: z.array(email) }),
  mailboxesGet: z.object({ list: z.array(z.object({ mailboxIds: mailboxIDs })) }),
  emailQuery: z.object({ ids: idList }),
  sentLookup: z.object({ list: z.array(sentEmail) }),
  submissionQuery: z.object({ ids: idList }),
  emailSet: z.object({
    updated: update.nullish(),
    notUpdated: notCreated.nullish(),
  }),
  upload: z.object({ blobId: z.string() }),
  identityGet: z.object({ list: z.array(identity) }),
  createResult: z.object({ created: created.nullish(), notCreated: notCreated.nullish() }),
  hostCursor: z.object({
    state: z.string(),
    pending: idList.default([]),
    resync: z.object({ after: z.string().nullable() }).nullable().default(null),
  }),
};
