import type { HostChanges, HostMail, MailHost } from '@heynixie/mail';
import { buildJMAPClient } from './build-jmap-client';
import { JMAPError } from './jmap-error';
import { jmapSchemas } from './jmap-schemas';

export interface FastmailMailHostOptions {
  // adds the token on the host, so the adapter holds none
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;

  // the JMAP session resource, such as https://api.fastmail.com/jmap/session
  readonly sessionURL: string;

  // the assistant's own address, which names the identity that sends
  readonly address: string;
}

type Role = 'inbox' | 'drafts' | 'sent';

// The most mail that one request reads or lists.
const pageSize = 50;

// The mail host on Fastmail's JMAP API, for the one address that the account serves. It reads the
// inbox by Email/changes, sends through an import and a submission, and never deletes mail.
export function buildFastmailMailHost(options: FastmailMailHostOptions): MailHost {
  const client = buildJMAPClient(options);

  const mailboxIDs = new Map<Role, string>();

  const readMailboxID = async (role: Role): Promise<string> => {
    const known = mailboxIDs.get(role);

    if (known !== undefined) {
      return known;
    }

    const mailboxes = await client.call('Mailbox/get', { ids: null }, jmapSchemas.mailboxGet);

    for (const mailbox of mailboxes.list) {
      if (mailbox.role === 'inbox' || mailbox.role === 'drafts' || mailbox.role === 'sent') {
        mailboxIDs.set(mailbox.role, mailbox.id);
      }
    }

    const found = mailboxIDs.get(role);

    if (found === undefined) {
      throw new JMAPError(`the Fastmail account has no ${role} mailbox`);
    }

    return found;
  };

  const readState = async (): Promise<string> => {
    const reply = await client.call('Email/get', { ids: [] }, jmapSchemas.emailState);

    return reply.state;
  };

  const readIdentityID = async (): Promise<string> => {
    const identities = await client.call('Identity/get', { ids: null }, jmapSchemas.identityGet);

    const own = identities.list.find(
      (identity) => identity.email.toLowerCase() === options.address.toLowerCase(),
    );

    if (own === undefined) {
      throw new JMAPError('the Fastmail account has no identity for the assistant address');
    }

    return own.id;
  };

  // The ids of the mail created since the state, with the state after them, or null when Fastmail
  // no longer holds the changes since it.
  const readCreated = async (
    sinceState: string,
  ): Promise<{ readonly ids: readonly string[]; readonly state: string } | null> => {
    const ids: string[] = [];
    let state = sinceState;
    let hasMore = true;

    while (hasMore) {
      try {
        const changes = await client.call(
          'Email/changes',
          { sinceState: state, maxChanges: pageSize },
          jmapSchemas.emailChanges,
        );

        ids.push(...changes.created);

        state = changes.newState;
        hasMore = changes.hasMoreChanges;
      } catch (error) {
        if (error instanceof JMAPError && error.type === 'cannotCalculateChanges') {
          return null;
        }

        throw error;
      }
    }

    return { ids, state };
  };

  // The mail among the ids that lies in the inbox, oldest first, as the raw message that Fastmail
  // holds. A mail that moved out of the inbox since it arrived is not delivered.
  const readInboxMails = async (ids: readonly string[]): Promise<HostMail[]> => {
    const inboxID = await readMailboxID('inbox');

    const found: { id: string; blobId: string; receivedAtMs: number }[] = [];

    for (let start = 0; start < ids.length; start += pageSize) {
      const emails = await client.call(
        'Email/get',
        {
          ids: ids.slice(start, start + pageSize),
          properties: ['id', 'blobId', 'receivedAt', 'mailboxIds'],
        },
        jmapSchemas.emailGet,
      );

      for (const email of emails.list) {
        if (email.mailboxIds[inboxID] === true) {
          found.push({
            id: email.id,
            blobId: email.blobId,
            receivedAtMs: Date.parse(email.receivedAt),
          });
        }
      }
    }

    found.sort((left, right) => left.receivedAtMs - right.receivedAtMs);

    const mails: HostMail[] = [];

    for (const email of found) {
      const raw = await client.readBlob(email.blobId);

      mails.push({ hostMessageID: email.id, receivedAt: email.receivedAtMs, raw });
    }

    return mails;
  };

  // Every mail of the inbox, listed after the state is taken, so mail that arrives during the read
  // shows in the changes after that state.
  const readEveryInboxMail = async (): Promise<HostChanges> => {
    const state = await readState();
    const inboxID = await readMailboxID('inbox');

    const ids: string[] = [];
    let isLastPage = false;

    while (!isLastPage) {
      const page = await client.call(
        'Email/query',
        {
          filter: { inMailbox: inboxID },
          sort: [{ property: 'receivedAt', isAscending: true }],
          position: ids.length,
          limit: pageSize,
        },
        jmapSchemas.emailQuery,
      );

      ids.push(...page.ids);

      isLastPage = page.ids.length < pageSize;
    }

    return { kind: 'resynced', cursor: { state }, mails: await readInboxMails(ids) };
  };

  const readChangesSince = async (cursor: unknown): Promise<HostChanges> => {
    const own = jmapSchemas.hostCursor.safeParse(cursor);

    if (!own.success) {
      return readEveryInboxMail();
    }

    const created = await readCreated(own.data.state);

    if (created === null) {
      return readEveryInboxMail();
    }

    const mails = await readInboxMails(created.ids);

    return { kind: 'changes', cursor: { state: created.state }, mails };
  };

  return {
    begin: async () => {
      const state = await readState();

      return { state };
    },
    readChanges: async (cursor) => {
      try {
        return await readChangesSince(cursor);
      } catch (error) {
        return toFailure(error);
      }
    },
    send: async (mail) => {
      const draftsID = await readMailboxID('drafts');
      const sentID = await readMailboxID('sent');
      const identityID = await readIdentityID();
      const blobID = await client.writeBlob(mail.raw);

      const imported = await client.call(
        'Email/import',
        {
          emails: {
            draft: { blobId: blobID, mailboxIds: { [draftsID]: true }, keywords: { $draft: true } },
          },
        },
        jmapSchemas.createResult,
      );

      const emailID = imported.created?.['draft']?.id;

      if (emailID === undefined) {
        const type = imported.notCreated?.['draft']?.type ?? 'unknown';

        throw new JMAPError(`Fastmail did not take the mail: ${type}`);
      }

      const submitted = await client.call(
        'EmailSubmission/set',
        {
          create: { submission: { identityId: identityID, emailId: emailID } },
          onSuccessUpdateEmail: {
            '#submission': {
              [`mailboxIds/${draftsID}`]: null,
              [`mailboxIds/${sentID}`]: true,
              'keywords/$draft': null,
            },
          },
        },
        jmapSchemas.createResult,
      );

      if (submitted.created?.['submission'] === undefined) {
        const type = submitted.notCreated?.['submission']?.type ?? 'unknown';

        throw new JMAPError(`Fastmail did not send the mail: ${type}`);
      }

      return { hostMessageID: emailID };
    },
    readSentTexts: async (messageIDHeader) => {
      const sentID = await readMailboxID('sent');

      const found = await client.call(
        'Email/query',
        {
          filter: { inMailbox: sentID, header: ['Message-ID', `<${messageIDHeader}>`] },
          limit: 1,
        },
        jmapSchemas.emailQuery,
      );

      const [hostMessageID] = found.ids;

      return hostMessageID === undefined ? null : { hostMessageID };
    },
  };
}

// The failed answer that the source backs off on. Only a JMAPError's reason shows, because it never
// holds the token or the server's own text.
function toFailure(error: unknown): HostChanges {
  if (error instanceof JMAPError) {
    return {
      kind: 'failed',
      reason: error.message,
      ...(error.retryAfterMs === null ? {} : { after: error.retryAfterMs }),
    };
  }

  return { kind: 'failed', reason: 'Fastmail could not be read' };
}
