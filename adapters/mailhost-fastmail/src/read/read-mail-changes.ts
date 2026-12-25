import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { JMAPError } from '../jmap/jmap-error.ts';
import { DELIVERED_TO, JMAP_SCHEMAS } from '../jmap/jmap-schemas.ts';
import type { Email } from '../jmap/jmap-schemas.ts';
import { readMailboxIDs } from '../jmap/read-mailbox-ids.ts';
import type { HostChanges, HostMail, JMAPAccount, ReadLimits } from '../types.ts';
import { buildStandInMessage } from './build-stand-in-message.ts';
import { isForAddress } from './is-for-address.ts';

const cursorSchema = z.object({
  state: z.string(),

  // The mails that the last read left.
  pending: z.array(z.string()),

  // Where a scan of the whole inbox goes on, and null when none is under way.
  scan: z.object({ after: z.string().nullable() }).nullable(),
});

export interface ChangesQuery {
  readonly cursor: JsonValue;
  readonly address: string;
  readonly limits: ReadLimits;
}

// The place from which readMailChanges tells what is new.
export async function readCursorNow(account: JMAPAccount): Promise<Cursor> {
  const now = await account.call('Email/get', { ids: [] }, JMAP_SCHEMAS.emailState);

  return { state: now.state, pending: [], scan: null };
}

// The mails that came to the inbox for the address since the cursor, a batch at a time. When Fastmail no
// longer knows what changed since then, it scans the whole inbox, oldest first.
export async function readMailChanges(
  account: JMAPAccount,
  query: ChangesQuery,
): Promise<HostChanges> {
  const own = cursorSchema.safeParse(query.cursor);
  const start = own.success ? own.data : await readScanStart(account);

  const listed = await readListed(account, start);
  const batch = await readBatch(account, listed.cursor.pending, query);

  const cursor = { ...listed.cursor, pending: [...batch.rest] };

  return {
    cursor,
    mails: batch.mails,
    hasMore: listed.hasMore || cursor.pending.length > 0 || cursor.scan !== null,
  };
}

type Cursor = z.output<typeof cursorSchema>;

// Starts at the state of now, so what changes during the scan comes after it.
async function readScanStart(account: JMAPAccount): Promise<Cursor> {
  const now = await readCursorNow(account);

  return { ...now, scan: { after: null } };
}

interface Listed {
  readonly cursor: Cursor;
  readonly hasMore: boolean;
}

// The next IDs to read, as the cursor's pending, with the place after them.
async function readListed(account: JMAPAccount, start: Cursor): Promise<Listed> {
  if (start.pending.length > 0) {
    return { cursor: start, hasMore: true };
  }

  if (start.scan !== null) {
    const page = await readInboxPage(account, start.scan.after);

    // The mail that the scan stopped at has left the inbox, so the scan starts again.
    if (page === null) {
      return { cursor: { ...start, scan: { after: null } }, hasMore: true };
    }

    const last = page.at(-1);
    const scan = last === undefined ? null : { after: last };

    return { cursor: { ...start, pending: [...page], scan }, hasMore: true };
  }

  const changes = await readChangesPage(account, start.state);

  if (changes === null) {
    const scanning = await readScanStart(account);

    return { cursor: scanning, hasMore: true };
  }

  return {
    cursor: {
      state: changes.newState,

      // A mail that moves to the inbox is an update.
      pending: [...new Set([...changes.created, ...changes.updated])],
      scan: null,
    },
    hasMore: changes.hasMoreChanges,
  };
}

const PAGE = 50;

// The next IDs of the inbox after one, oldest first, or null when that one is gone. The scan goes on from
// the last ID that came, so a server that cuts the limit down skips nothing.
async function readInboxPage(
  account: JMAPAccount,
  after: string | null,
): Promise<readonly string[] | null> {
  const [inboxID] = await readMailboxIDs(account, ['inbox']);

  try {
    const page = await account.call(
      'Email/query',
      {
        filter: { inMailbox: inboxID },
        sort: [{ property: 'receivedAt', isAscending: true }],
        limit: PAGE,
        ...(after === null ? {} : { anchor: after, anchorOffset: 1 }),
      },
      JMAP_SCHEMAS.found,
    );

    return page.ids;
  } catch (error) {
    return toNullFor(error, 'anchorNotFound');
  }
}

function toNullFor(error: unknown, type: string): null {
  if (error instanceof JMAPError && error.type === type) {
    return null;
  }

  throw error;
}

// Null when Fastmail no longer holds the changes since the state.
async function readChangesPage(account: JMAPAccount, sinceState: string) {
  try {
    return await account.call(
      'Email/changes',
      { sinceState, maxChanges: PAGE },
      JMAP_SCHEMAS.emailChanges,
    );
  } catch (error) {
    return toNullFor(error, 'cannotCalculateChanges');
  }
}

// The most mails that one read hands over.
const BATCH_MAILS = 25;

const PROPERTIES = [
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
  DELIVERED_TO,
];

interface Batch {
  readonly mails: readonly HostMail[];

  // The IDs that it leaves for the next read.
  readonly rest: readonly string[];
}

async function readBatch(
  account: JMAPAccount,
  ids: readonly string[],
  query: ChangesQuery,
): Promise<Batch> {
  if (ids.length === 0) {
    return { mails: [], rest: [] };
  }

  const [inboxID = ''] = await readMailboxIDs(account, ['inbox']);
  const identities = await account.call('Identity/get', { ids: null }, JMAP_SCHEMAS.identities);

  const others = identities.list
    .map((identity) => identity.email.toLowerCase())
    .filter((email) => email !== query.address);

  const listed = await account.call(
    'Email/get',
    { ids: ids.slice(0, BATCH_MAILS), properties: PROPERTIES },
    JMAP_SCHEMAS.emails,
  );

  const found = listed.list
    .filter(
      (email) => email.mailboxIds[inboxID] === true && isForAddress(email, query.address, others),
    )
    .toSorted((left, right) => Date.parse(left.receivedAt) - Date.parse(right.receivedAt));

  const mails: HostMail[] = [];
  let heldBytes = 0;

  for (const [index, email] of found.entries()) {
    heldBytes += Math.min(email.size, query.limits.readableBytes);

    if (mails.length > 0 && heldBytes > query.limits.batchBytes) {
      const left = found.slice(index).map((one) => one.id);

      return { mails, rest: [...left, ...ids.slice(BATCH_MAILS)] };
    }

    const mail = await readMail(account, email, query.limits);

    mails.push(mail);
  }

  return { mails, rest: ids.slice(BATCH_MAILS) };
}

async function readMail(account: JMAPAccount, email: Email, limits: ReadLimits): Promise<HostMail> {
  const raw =
    email.size > limits.readableBytes
      ? buildStandInMessage({
          messageID: email.messageId?.[0] ?? null,
          from: email.from?.[0]?.email ?? null,
          subject: email.subject ?? null,
          receivedAt: email.receivedAt,
          size: email.size,
        })
      : await account.readBlob(email.blobId);

  return { hostID: email.id, receivedAtMs: Date.parse(email.receivedAt), raw };
}
