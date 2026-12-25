import type { MailMatch } from './mail-match.ts';

export interface MatchedMail {
  readonly accountID: string;

  // The address of the sender alone, in lower case.
  readonly fromAddress: string;
  readonly subject: string;

  // nixie's ID of its thread, or null for one that nixie never showed.
  readonly threadID: string | null;

  // What nixie sent in its thread, by nixie's IDs.
  readonly answers: ReadonlySet<string>;
}

// Whether the mail is what a wait asks for. Every field that the wait gives has to fit.
export function isMailMatch(match: MailMatch, mail: MatchedMail): boolean {
  const isSender =
    match.from === undefined || match.from.some((sender) => isSentBy(sender, mail.fromAddress));

  const hasSubject =
    match.subject === undefined || mail.subject.toLowerCase().includes(match.subject.toLowerCase());

  return (
    isSender &&
    hasSubject &&
    (match.accountID === undefined || match.accountID === mail.accountID) &&
    (match.threadID === undefined || match.threadID === mail.threadID) &&
    (match.answersID === undefined || mail.answers.has(match.answersID))
  );
}

function isSentBy(sender: string, from: string): boolean {
  return sender.startsWith('@') ? from.slice(from.lastIndexOf('@')) === sender : from === sender;
}
