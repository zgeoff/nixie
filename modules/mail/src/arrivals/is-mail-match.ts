import type { MailMatch } from './mail-match.ts';
import { OWNER } from './mail-match.ts';

export interface MatchedMail {
  readonly from: string;
  readonly subject: string;
  readonly threadID: string;
}

// Whether the mail is what a wait asks for. Every field that the wait gives has to fit, in any case.
export function isMailMatch(match: MailMatch, mail: MatchedMail, isYours: boolean): boolean {
  const from = mail.from.toLowerCase();

  const isSender =
    match.from === undefined ||
    match.from.some((sender) => (sender === OWNER ? isYours : isSentBy(sender, from)));

  const hasSubject =
    match.subject === undefined || toComparable(mail.subject).includes(toComparable(match.subject));

  return (
    isSender && hasSubject && (match.threadID === undefined || match.threadID === mail.threadID)
  );
}

// An accented letter can come as one character or as two.
function toComparable(text: string): string {
  return text.normalize('NFC').toLowerCase();
}

// Whether a sender is the address, or lies in the domain, of a filter in lower case.
export function isSentBy(filter: string, from: string): boolean {
  return filter.startsWith('@') ? from.slice(from.lastIndexOf('@')) === filter : from === filter;
}
