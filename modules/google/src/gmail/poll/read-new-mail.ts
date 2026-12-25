import type { Gmail } from '../../wire/gmail/create-gmail.ts';
import type { GmailMessage } from '../../wire/gmail/parse-gmail-message.ts';
import { GoogleAnswerError } from '../../wire/google-answer-error.ts';
import type { PollStart } from './read-poll-start.ts';

export interface NewMail {
  // Where the next poll begins.
  readonly place: string;

  // Each mail that came, once.
  readonly mails: readonly GmailMessage[];
}

// Mail that you sent or drafted, or that Gmail put in spam or in the trash, is no arrival.
const LEFT_OUT: ReadonlySet<string> = new Set(['SENT', 'DRAFT', 'SPAM', 'TRASH']);

// Reads what came to a mailbox since the last poll, and the threads that nixie sent mail into since
// then, where an answer can be older than nixie's own record of the mail.
export async function readNewMail(
  gmail: Pick<Gmail, 'readAdded' | 'readList' | 'readMessage' | 'readPlace' | 'readThreadIDs'>,
  start: PollStart,
): Promise<NewMail> {
  const added = await readChanges(gmail, start.last);

  const ids = new Set(added.ids);

  for (const threadID of start.sentThreads) {
    const inThread = await readOrNull(() => gmail.readThreadIDs(threadID));

    for (const id of inThread ?? []) {
      ids.add(id);
    }
  }

  const mails: GmailMessage[] = [];

  // Each mail alone, because a stranger's thread can be too large to read whole.
  for (const id of ids) {
    const mail = await readOrNull(() => gmail.readMessage(id, 'metadata'));

    if (mail !== null && !mail.labels.some((label) => LEFT_OUT.has(label))) {
      mails.push(mail);
    }
  }

  return { place: added.place, mails };
}

interface Changes {
  readonly ids: readonly string[];
  readonly place: string;
}

// The first poll takes its place and reads no old mail. Gmail answers that a place is missing once it
// no longer keeps the history since then.
async function readChanges(
  gmail: Pick<Gmail, 'readAdded' | 'readList' | 'readPlace'>,
  last: PollStart['last'],
): Promise<Changes> {
  if (last === null) {
    const place = await gmail.readPlace();

    return { ids: [], place };
  }

  const added = await readOrNull(() => readAdded(gmail, last.place));

  return added ?? readRecent(gmail, last.atMs);
}

// null for what Gmail no longer has.
async function readOrNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof GoogleAnswerError && error.isMissing) {
      return null;
    }

    throw error;
  }
}

async function readAdded(gmail: Pick<Gmail, 'readAdded'>, since: string): Promise<Changes> {
  const ids: string[] = [];
  let place = since;
  let pageToken: string | undefined;

  do {
    const page = await gmail.readAdded(since, pageToken);

    ids.push(...page.ids);

    place = page.place;
    pageToken = page.next ?? undefined;
  } while (pageToken !== undefined);

  return { ids, place };
}

const OVERLAP_MS = 10 * 60_000;
const PAGE = 500;

// Takes the new place first, so a mail that comes in between is in the list or after the place.
async function readRecent(
  gmail: Pick<Gmail, 'readList' | 'readPlace'>,
  sinceMs: number,
): Promise<Changes> {
  const place = await gmail.readPlace();

  const after = Math.max(0, Math.floor((sinceMs - OVERLAP_MS) / 1000));
  const ids: string[] = [];
  let pageToken: string | undefined;

  do {
    const page = await gmail.readList({
      query: `after:${String(after)} -in:sent -in:drafts`,
      limit: PAGE,
      pageToken,
    });

    ids.push(...page.ids);

    pageToken = page.next ?? undefined;
  } while (pageToken !== undefined);

  return { ids, place };
}
