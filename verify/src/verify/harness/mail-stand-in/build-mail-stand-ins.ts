import type { StandInFastmail } from '@heynixie/mailhost-fastmail/test-utils';

const API = 'https://api.fastmail.com';
const DOWNLOADS = 'https://www.fastmailusercontent.com';

// The addresses that stand in for the mail service. The mailbox names the real places from then on, as the
// service does, so the rules of nixie judge those.
export function buildMailStandIns(mailbox: StandInFastmail): Readonly<Record<string, string>> {
  mailbox.behaviour.names.api = API;
  mailbox.behaviour.names.download = DOWNLOADS;

  return { [API]: mailbox.origin, [DOWNLOADS]: mailbox.origin };
}
