import type { HostChanges, HostCursor, HostMail } from '@heynixie/mail';
import type { z } from 'zod';
import type { Account } from '../jmap/build-account';
import type { JMAPClient } from '../jmap/build-jmap-client';
import { JMAPError } from '../jmap/jmap-error';
import { jmapSchemas } from '../jmap/jmap-schemas';
import type { MailReadLimits } from '../types';
import { buildStandInMessage } from './build-stand-in-message';

export interface MailReader {
  readonly begin: () => Promise<HostCursor>;
  readonly readChanges: (cursor: HostCursor) => Promise<HostChanges>;
}

type Cursor = z.output<typeof jmapSchemas.hostCursor>;

type Email = z.output<typeof jmapSchemas.emailGet>['list'][number];

const deliveredToProperty = 'header:X-Delivered-To:asText:all';
const mebibyte = 1024 * 1024;

// The most mail ids that one request lists or reads.
const pageSize = 50;

// The most mail that one read hands over, and the most bytes of raw mail it holds at once, so a
// large backlog reaches nixie in batches that its cursor checkpoints.
const batchMailCount = 25;

// A test passes smaller limits, so it reaches each one without building megabytes of mail.
const mailReadLimits: MailReadLimits = { batchBytes: 32 * mebibyte, readableBytes: 30 * mebibyte };

// Reads the inbox of the account for the one address it serves. A read hands over a batch of the
// mail that arrived since the cursor, oldest first. Mail that a batch leaves, and the page of a
// listing that a resync has not finished, stay in the cursor for the next read.
export function buildMailReader(
  client: JMAPClient,
  account: Account,
  address: string,
  limits: MailReadLimits = mailReadLimits,
): MailReader {
  const readState = async (): Promise<string> => {
    const reply = await client.call('Email/get', { ids: [] }, jmapSchemas.emailState);

    return reply.state;
  };

  // The ids changed since the state, with the state after them, or null when Fastmail no longer
  // holds the changes since it.
  const readChangesPage = async (sinceState: string) => {
    try {
      return await client.call(
        'Email/changes',
        { sinceState, maxChanges: pageSize },
        jmapSchemas.emailChanges,
      );
    } catch (error) {
      if (error instanceof JMAPError && error.type === 'cannotCalculateChanges') {
        return null;
      }

      throw error;
    }
  };

  // The ids of the next page of the inbox after the anchor, oldest first, or null when Fastmail no
  // longer holds the anchor. The ids that come back, not the limit asked for, tell where the next
  // page starts, so a server that cuts the limit down skips nothing.
  const readInboxPage = async (after: string | null): Promise<readonly string[] | null> => {
    const inboxID = await account.readMailboxID('inbox');

    try {
      const page = await client.call(
        'Email/query',
        {
          filter: { inMailbox: inboxID },
          sort: [{ property: 'receivedAt', isAscending: true }],
          limit: pageSize,
          ...(after === null ? {} : { anchor: after, anchorOffset: 1 }),
        },
        jmapSchemas.emailQuery,
      );

      return page.ids;
    } catch (error) {
      if (error instanceof JMAPError && error.type === 'anchorNotFound') {
        return null;
      }

      throw error;
    }
  };

  const readEmails = async (ids: readonly string[]): Promise<Email[]> => {
    const emails = await client.call(
      'Email/get',
      {
        ids,
        properties: [
          'id',
          'blobId',
          'receivedAt',
          'size',
          'mailboxIds',
          'to',
          'cc',
          'from',
          'subject',
          'messageId',
          deliveredToProperty,
        ],
      },
      jmapSchemas.emailGet,
    );

    return emails.list;
  };

  const readMail = async (email: Email): Promise<HostMail> => {
    const receivedAtMs = Date.parse(email.receivedAt);

    const raw =
      email.size > limits.readableBytes
        ? buildStandInMessage({
            messageID: email.messageId?.[0] ?? null,
            from: email.from?.[0]?.email ?? null,
            subject: email.subject ?? null,
            receivedAt: email.receivedAt,
            size: email.size,
          })
        : await client.readBlob(email.blobId);

    return { hostMessageID: email.id, receivedAt: receivedAtMs, raw };
  };

  // The mail that the ids name and that lies in the inbox for the address, oldest first, up to the
  // batch bounds, with the ids that the batch leaves for the next read.
  const readBatch = async (
    ids: readonly string[],
  ): Promise<{ readonly mails: HostMail[]; readonly rest: readonly string[] }> => {
    if (ids.length === 0) {
      return { mails: [], rest: [] };
    }

    const [inboxID, identities] = await Promise.all([
      account.readMailboxID('inbox'),
      account.readIdentityAddresses(),
    ]);

    const others = identities.filter((identity) => identity !== address.toLowerCase());
    const taken = ids.slice(0, batchMailCount);

    const listed = await readEmails(taken);

    const found = listed
      .filter((email) => email.mailboxIds[inboxID] === true && isForAddress(email, address, others))
      .toSorted((left, right) => Date.parse(left.receivedAt) - Date.parse(right.receivedAt));

    const mails: HostMail[] = [];
    let heldBytes = 0;

    for (const [index, email] of found.entries()) {
      const bytes = Math.min(email.size, limits.readableBytes);

      if (mails.length > 0 && heldBytes + bytes > limits.batchBytes) {
        return {
          mails,
          rest: [...found.slice(index).map((left) => left.id), ...ids.slice(batchMailCount)],
        };
      }

      const mail = await readMail(email);

      mails.push(mail);

      heldBytes += bytes;
    }

    return { mails, rest: ids.slice(batchMailCount) };
  };

  const readCursorChanges = async (start: Cursor, isResynced: boolean): Promise<HostChanges> => {
    let state = start.state;
    let pending: readonly string[] = start.pending;
    let resync = start.resync;
    let kind: 'changes' | 'resynced' = isResynced || resync !== null ? 'resynced' : 'changes';

    while (pending.length === 0) {
      if (resync !== null) {
        const ids = await readInboxPage(resync.after);

        if (ids === null) {
          resync = { after: null };
        } else if (ids.length === 0) {
          resync = null;
          break;
        } else {
          pending = ids;
          resync = { after: ids.at(-1) ?? null };
        }

        continue;
      }

      const page = await readChangesPage(state);

      if (page === null) {
        state = await readState();

        resync = { after: null };
        kind = 'resynced';
        continue;
      }

      pending = [...new Set([...page.created, ...page.updated])];
      state = page.newState;

      if (!page.hasMoreChanges) {
        break;
      }
    }

    const batch = await readBatch(pending);

    return { kind, cursor: { state, pending: batch.rest, resync }, mails: batch.mails };
  };

  return {
    begin: async () => {
      const state = await readState();

      return { state, pending: [], resync: null };
    },
    readChanges: async (cursor) => {
      const own = jmapSchemas.hostCursor.safeParse(cursor);

      if (!own.success) {
        const state = await readState();

        return readCursorChanges({ state, pending: [], resync: { after: null } }, true);
      }

      return readCursorChanges(own.data, false);
    },
  };
}

// The address a delivered-to header names owns the mail, even when it was only in the Bcc. Without
// the header, mail that names another identity and not this address belongs to that identity; mail
// that names none, such as a list's, is this address's.
function isForAddress(email: Email, address: string, others: readonly string[]): boolean {
  const delivered = (email[deliveredToProperty] ?? []).map((entry) =>
    entry.replaceAll(/[<>\s]/gu, '').toLowerCase(),
  );

  if (delivered.length > 0) {
    return delivered.includes(address.toLowerCase());
  }

  const named = [...(email.to ?? []), ...(email.cc ?? [])].map((entry) =>
    entry.email.toLowerCase(),
  );

  if (named.includes(address.toLowerCase())) {
    return true;
  }

  return !named.some((entry) => others.includes(entry));
}
