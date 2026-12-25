import type { ReadTx } from '@heynixie/kernel';
import { isMessageIDText, toMailAddress } from '@heynixie/mail-text';
import { readMail } from '../state/read-mails.ts';
import type { MailScope } from '../types.ts';

export interface Reply {
  readonly to: string;
  readonly subject: string;

  // What the mail answers, nearest first.
  readonly references: readonly string[];
  readonly threadID: string;
}

const MOST_REFERENCES = 50;
const MOST_SUBJECT_CHARS = 998;

// Where an answer to the mail goes, and what it takes from it. The answer goes to the sender in the From
// line, or to the first recipient of a mail that nixie sent, and never to a "reply to" line, which
// anyone can write.
export async function readReply(
  tx: Pick<ReadTx<MailScope>, 'db' | 'readPayloads'>,
  mailID: string,
): Promise<Reply | 'unknown-mail' | 'no-reply-address'> {
  const mail = await readMail(tx, mailID);

  if (mail === null) {
    return 'unknown-mail';
  }

  const words = mail.words;
  const other = mail.row.state === 'received' ? words.from : (words.to[0] ?? '');
  const to = toMailAddress(other);

  if (to === null) {
    return 'no-reply-address';
  }

  // A mail that names itself by nothing can't be answered by name, so its reply names nothing.
  const answered = words.messageID === null ? [] : [words.messageID, ...words.references];

  return {
    to,
    subject: (/^re:/iu.test(words.subject) ? words.subject : `Re: ${words.subject}`).slice(
      0,
      MOST_SUBJECT_CHARS,
    ),

    // A stranger wrote them, so one that no header may hold is left out.
    references: answered.filter((id) => isMessageIDText(id)).slice(0, MOST_REFERENCES),
    threadID: mail.row.thread_id,
  };
}
