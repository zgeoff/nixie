import { field } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import type { OfferedTriggers } from '@heynixie/threads';
import { ACCOUNT_SUBJECT_TYPE } from '../../constants.ts';
import { buildItemDigest } from '../../items/build-item-digest.ts';
import { readItemID } from '../../items/read-item-id.ts';
import { readAccount } from '../../state/read-account.ts';
import type { Account, GoogleScope } from '../../types.ts';
import type { GmailMessage } from '../../wire/gmail/parse-gmail-message.ts';
import { isMailMatch } from '../arrivals/is-mail-match.ts';
import type { MAIL_OFFERS } from '../arrivals/mail-offers.ts';
import { MAIL_KINDS, MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { buildMailFacts } from '../mail/build-mail-facts.ts';
import { writeSeenMail } from '../mail/write-seen-mail.ts';
import type { NewMail } from './read-new-mail.ts';
import type { PollStart } from './read-poll-start.ts';

export type PollTriggers = Pick<OfferedTriggers<typeof MAIL_OFFERS>, 'fire'>;

interface Polled {
  readonly account: Account;
  readonly start: PollStart;
  readonly found: NewMail;
}

// Fires for each mail that came and moves the account's place, in one write, so a crash loses no mail.
export async function writePolled(
  tx: WriteTx<GoogleScope>,
  triggers: PollTriggers,
  polled: Polled,
): Promise<void> {
  const account = polled.account;
  const start = polled.start;
  const found = polled.found;

  const now = await readAccount(tx, account.accountID);

  // You turned it off, forgot it or signed in again while the poll was out.
  if (now === null || !now.isOn || now.signedInSeq !== account.signedInSeq) {
    return;
  }

  for (const mail of found.mails) {
    await writeArrival(tx, triggers, account.accountID, mail);
  }

  if (found.place !== start.last?.place || start.sentSeq > 0) {
    await tx.append({
      kind: MAIL_KINDS.polled,
      subject: { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID },
      clear: { place: found.place, sentSeq: start.sentSeq },
    });
  }
}

const messageIDSchema = field.id(MESSAGE_SUBJECT_TYPE);

// Keeps the facts of a mail that something waits for. Any other mail leaves nothing.
async function writeArrival(
  tx: WriteTx<GoogleScope>,
  triggers: PollTriggers,
  accountID: Account['accountID'],
  mail: GmailMessage,
): Promise<void> {
  const facts = buildMailFacts(mail);

  const threadItem = {
    type: THREAD_SUBJECT_TYPE,
    accountID,
    googleID: mail.threadID,
  } as const;

  // A wait can name an earlier ID of the same Gmail thread, even after a later search gave it another.
  const digest = buildItemDigest(tx, threadItem);

  const threads = await tx.db
    .selectFrom('google_items')
    .select('item_id')
    .where('digest', '=', digest)
    .execute();

  const answered = await tx.db
    .selectFrom('google_sent')
    .select('message_id')
    .where('thread_digest', '=', digest)
    .execute();

  const arrived = {
    accountID,
    fromAddress: facts.fromAddress,
    subject: facts.subject,
    threadIDs: new Set(threads.map((row) => row.item_id)),
    answers: new Set(answered.map((row) => row.message_id)),
  };

  const known = await readItemID(tx, { type: MESSAGE_SUBJECT_TYPE, accountID, googleID: mail.id });

  const messageID = known ?? tx.newSubject(MESSAGE_SUBJECT_TYPE).id;
  const account = { type: ACCOUNT_SUBJECT_TYPE, id: accountID } as const;
  let isHeard = false;

  await triggers.fire(tx.wired, 'mail-arrived', {
    atMs: mail.atMs,
    uses: [account],
    isMatch: (match) => {
      const isMatched = isMailMatch(match, arrived);

      isHeard ||= isMatched;

      return isMatched;
    },
    message: {
      key: `${accountID}|${mail.id}`,
      value: {
        messageID: messageIDSchema.parse(messageID),
        from: facts.from,
        subject: facts.subject,
      },
    },
  });

  if (isHeard) {
    await writeSeenMail(tx, { accountID, googleID: mail.id, facts, messageID });
  }
}
