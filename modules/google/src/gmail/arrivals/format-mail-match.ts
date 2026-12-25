import type { MailMatch } from './mail-match.ts';

// What a wait asks for, in words a person reads, such as mail from @seeds.example, subject "order".
export function formatMailMatch(match: MailMatch): string {
  const kind = match.answersID === undefined ? 'mail' : 'an answer to a mail';

  const parts = [
    match.from === undefined ? kind : `${kind} from ${match.from.join(' or ')}`,
    ...(match.subject === undefined ? [] : [`subject "${match.subject}"`]),
    ...(match.threadID === undefined ? [] : ['in one mail thread']),
    ...(match.accountID === undefined ? [] : ['in one Google account']),
  ];

  return parts.join(', ');
}
