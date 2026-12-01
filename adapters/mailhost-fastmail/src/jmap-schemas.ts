import { z } from 'zod';

const idList = z.array(z.string());
const accounts = z.record(z.string(), z.string());
const methodResponse = z.tuple([z.string(), z.record(z.string(), z.unknown()), z.string()]);
const mailbox = z.object({ id: z.string(), role: z.string().nullable() });

const email = z.object({
  id: z.string(),
  blobId: z.string(),
  receivedAt: z.string(),
  mailboxIds: z.record(z.string(), z.boolean()),
});

const identity = z.object({ id: z.string(), email: z.string() });
const created = z.record(z.string(), z.object({ id: z.string() }));
const notCreated = z.record(z.string(), z.object({ type: z.string() }));

// The parts of Fastmail's JMAP answers that the adapter reads.
export const jmapSchemas = {
  session: z.object({
    apiUrl: z.url({ protocol: /^https$/u }),
    downloadUrl: z.string(),
    uploadUrl: z.string(),
    primaryAccounts: accounts,
  }),
  methodResponses: z.object({ methodResponses: z.array(methodResponse) }),
  errorArguments: z.object({ type: z.string() }),
  mailboxGet: z.object({ list: z.array(mailbox) }),
  emailState: z.object({ state: z.string() }),
  emailChanges: z.object({
    newState: z.string(),
    hasMoreChanges: z.boolean(),
    created: idList,
  }),
  emailGet: z.object({ list: z.array(email) }),
  emailQuery: z.object({ ids: idList }),
  upload: z.object({ blobId: z.string() }),
  identityGet: z.object({ list: z.array(identity) }),
  createResult: z.object({ created: created.nullish(), notCreated: notCreated.nullish() }),
  hostCursor: z.object({ state: z.string() }),
};
