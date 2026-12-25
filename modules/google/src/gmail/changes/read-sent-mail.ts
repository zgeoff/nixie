import type { Gmail, SentRef } from '../../wire/gmail/create-gmail.ts';
import type { GmailMessage } from '../../wire/gmail/parse-gmail-message.ts';

const LOOKS_BACK_MS = 10 * 60_000;

// The most mails of the Sent label that the look reads. With more, nobody can tell.
const MOST_LISTED = 200;
const PAGE = 100;
const AT_ONCE = 10;

// Looks for a mail by the Message-ID that nixie gave it: with Gmail's search, which can lag, and then
// among what the account sent since shortly before the attempt. null says only that nixie didn't find
// it.
export async function readSentMail(
  gmail: Gmail,
  headerID: string,
  startedAtMs: number,
): Promise<SentRef | null> {
  const searched = await gmail.readList({
    query: `rfc822msgid:${headerID}`,
    limit: AT_ONCE,
    isWhole: true,
  });

  const found = await readHolder(gmail, headerID, searched.ids);

  if (found !== null) {
    return found;
  }

  const after = Math.max(0, Math.floor((startedAtMs - LOOKS_BACK_MS) / 1000));
  let pageToken: string | undefined;

  for (let listed = 0; listed < MOST_LISTED; listed += PAGE) {
    const page = await gmail.readList({
      query: `after:${String(after)}`,
      labelID: 'SENT',
      limit: PAGE,
      pageToken,
      isWhole: true,
    });

    const sent = await readHolder(gmail, headerID, page.ids);

    if (sent !== null || page.next === null) {
      return sent;
    }

    pageToken = page.next;
  }

  return null;
}

async function readHolder(
  gmail: Gmail,
  headerID: string,
  ids: readonly string[],
): Promise<SentRef | null> {
  for (let start = 0; start < ids.length; start += AT_ONCE) {
    const batch = await Promise.all(
      ids.slice(start, start + AT_ONCE).map((id) => gmail.readMessage(id, 'metadata')),
    );

    const holder = batch.find((message) => hasHeaderID(message, headerID));

    if (holder !== undefined) {
      return { googleID: holder.id, threadGoogleID: holder.threadID };
    }
  }

  return null;
}

// Gmail can put a Message-ID of its own in place of the one it was given, and keep that in a second
// header.
function hasHeaderID(message: GmailMessage, headerID: string): boolean {
  return ['message-id', 'x-google-original-message-id'].some((name) => {
    const values = message.payload?.headers.get(name) ?? [];

    return values.some((value) => value.trim() === `<${headerID}>`);
  });
}
