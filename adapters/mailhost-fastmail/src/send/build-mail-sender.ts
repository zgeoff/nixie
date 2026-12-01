import type { MailHost } from '@heynixie/mail';
import type { Account } from '../jmap/build-account';
import type { JMAPClient } from '../jmap/build-jmap-client';
import { JMAPError, toErrorType } from '../jmap/jmap-error';
import { jmapSchemas } from '../jmap/jmap-schemas';

export type MailSender = Pick<MailHost, 'send' | 'readSentTexts'>;

const pageSize = 50;

// Sends through an import, a submission and a move to the sent mailbox, each of which a retry can
// repeat: an import of mail that Fastmail holds answers with that mail, and a mail with a
// submission is not submitted twice.
export function buildMailSender(client: JMAPClient, account: Account, address: string): MailSender {
  const importDraft = async (raw: Uint8Array, draftsID: string): Promise<string> => {
    const blobID = await client.writeBlob(raw);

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

    if (emailID !== undefined) {
      return emailID;
    }

    const refusal = imported.notCreated?.['draft'];

    if (refusal?.type === 'alreadyExists' && typeof refusal.existingId === 'string') {
      return refusal.existingId;
    }

    throw new JMAPError(`Fastmail did not take the mail: ${toErrorType(refusal?.type ?? '')}`);
  };

  const probeFiled = async (emailID: string, sentID: string): Promise<boolean> => {
    const emails = await client.call(
      'Email/get',
      { ids: [emailID], properties: ['mailboxIds'] },
      jmapSchemas.mailboxesGet,
    );

    return emails.list[0]?.mailboxIds[sentID] === true;
  };

  const probeSubmitted = async (emailID: string): Promise<boolean> => {
    const found = await client.call(
      'EmailSubmission/query',
      { filter: { emailIds: [emailID] }, limit: 1 },
      jmapSchemas.submissionQuery,
    );

    return found.ids.length > 0;
  };

  const writeSubmission = async (emailID: string, identityID: string): Promise<void> => {
    const submitted = await client.call(
      'EmailSubmission/set',
      { create: { submission: { identityId: identityID, emailId: emailID } } },
      jmapSchemas.createResult,
    );

    if (submitted.created?.['submission'] === undefined) {
      const type = toErrorType(submitted.notCreated?.['submission']?.type ?? '');

      throw new JMAPError(`Fastmail did not send the mail: ${type}`);
    }
  };

  const writeFiled = async (emailID: string, draftsID: string, sentID: string): Promise<void> => {
    const moved = await client.call(
      'Email/set',
      {
        update: {
          [emailID]: {
            [`mailboxIds/${draftsID}`]: null,
            [`mailboxIds/${sentID}`]: true,
            'keywords/$draft': null,
          },
        },
      },
      jmapSchemas.emailSet,
    );

    if (moved.notUpdated?.[emailID] !== undefined || moved.updated?.[emailID] === undefined) {
      throw new JMAPError('Fastmail sent the mail but did not file it in the sent mailbox');
    }
  };

  // The header filter matches any message whose header holds the text, so each hit is checked
  // against the parsed Message-ID.
  const readByMessageID = async (
    mailboxID: string,
    messageIDHeader: string,
  ): Promise<string | null> => {
    const hits: string[] = [];

    for (;;) {
      const page = await client.call(
        'Email/query',
        {
          filter: { inMailbox: mailboxID, header: ['Message-ID', `<${messageIDHeader}>`] },
          position: hits.length,
          limit: pageSize,
        },
        jmapSchemas.emailQuery,
      );

      if (page.ids.length === 0) {
        return null;
      }

      hits.push(...page.ids);

      const emails = await client.call(
        'Email/get',
        { ids: page.ids, properties: ['id', 'messageId'] },
        jmapSchemas.sentLookup,
      );

      const exact = emails.list.find(
        (email) => email.messageId?.includes(messageIDHeader) === true,
      );

      if (exact !== undefined) {
        return exact.id;
      }
    }
  };

  return {
    send: async (mail) => {
      const draftsID = await account.readMailboxID('drafts');
      const sentID = await account.readMailboxID('sent');
      const identityID = await account.readIdentityID(address);
      const emailID = await importDraft(mail.raw, draftsID);
      const isFiled = await probeFiled(emailID, sentID);

      if (isFiled) {
        return { hostMessageID: emailID };
      }

      const isSubmitted = await probeSubmitted(emailID);

      if (!isSubmitted) {
        await writeSubmission(emailID, identityID);
      }

      await writeFiled(emailID, draftsID, sentID);

      return { hostMessageID: emailID };
    },
    readSentTexts: async (messageIDHeader) => {
      const sentID = await account.readMailboxID('sent');
      const inSent = await readByMessageID(sentID, messageIDHeader);

      if (inSent !== null) {
        return { hostMessageID: inSent };
      }

      // A mail that Fastmail took for submission and then failed to file stays in the drafts, and
      // it is delivered all the same.
      const draftsID = await account.readMailboxID('drafts');
      const inDrafts = await readByMessageID(draftsID, messageIDHeader);

      if (inDrafts === null || !(await probeSubmitted(inDrafts))) {
        return null;
      }

      return { hostMessageID: inDrafts };
    },
  };
}
