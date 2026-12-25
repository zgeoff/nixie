import type { JsonValue } from '@heynixie/kernel';
import { SESSION_URL, openJMAPAccount } from './jmap/open-jmap-account.ts';
import { readCursorNow, readMailChanges } from './read/read-mail-changes.ts';
import { readSentMail } from './send/read-sent-mail.ts';
import { sendMail } from './send/send-mail.ts';
import type { FastmailOptions, OutgoingMail, Outside } from './types.ts';

const MIB = 1024 * 1024;
const LIMITS = { batchBytes: 32 * MIB, readableBytes: 30 * MIB };

// One mailbox at Fastmail, over JMAP. It never deletes a mail there.
export function createFastmailHost(options: FastmailOptions) {
  const limits = options.limits ?? LIMITS;

  return {
    // The session, and then the hosts of the download URLs that a session names.
    origins: [
      new URL(options.sessionURL ?? SESSION_URL).origin,
      'https://www.fastmailusercontent.com',
      'https://ams-www.fastmailusercontent.com',
    ],

    // A session names the API on a host of the account's region, such as ams.api.fastmail.com, and
    // Fastmail lists those hosts nowhere.
    hostSuffixes: ['.api.fastmail.com'],
    begin: async (out: Outside) => {
      const account = await openJMAPAccount(out, options);
      const cursor = await readCursorNow(account);

      return cursor;
    },
    readChanges: async (out: Outside, cursor: JsonValue) => {
      const account = await openJMAPAccount(out, options);
      const changes = await readMailChanges(account, { cursor, address: out.address, limits });

      return changes;
    },
    send: (out: Outside, mail: OutgoingMail) =>
      sendMail({ open: () => openJMAPAccount(out, options), address: out.address }, mail),
    readSent: async (out: Outside, messageID: string) => {
      const account = await openJMAPAccount(out, options);
      const sent = await readSentMail(account, messageID);

      return sent;
    },
  };
}
