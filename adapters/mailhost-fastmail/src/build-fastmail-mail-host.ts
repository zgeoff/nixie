import type { HostChanges, MailHost } from '@heynixie/mail';
import { buildAccount } from './jmap/build-account';
import { buildJMAPClient } from './jmap/build-jmap-client';
import { JMAPError } from './jmap/jmap-error';
import { buildMailReader } from './read/build-mail-reader';
import { buildMailSender } from './send/build-mail-sender';
import type { MailReadLimits } from './types';

export interface FastmailMailHostOptions {
  // adds the token on the host, so the adapter holds none
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;

  // the JMAP session resource, such as https://api.fastmail.com/jmap/session
  readonly sessionURL: string;

  // the assistant's own address, which names the identity that sends
  readonly address: string;

  // the real limits unless a test passes smaller ones
  readonly readLimits?: MailReadLimits;
}

// The mail host on Fastmail's JMAP API, for the one address that the account serves. It reads the
// inbox by Email/changes, sends through an import and a submission, and never deletes mail.
export function buildFastmailMailHost(options: FastmailMailHostOptions): MailHost {
  const client = buildJMAPClient(options);
  const account = buildAccount(client);
  const reader = buildMailReader(client, account, options.address, options.readLimits);
  const sender = buildMailSender(client, account, options.address);

  return {
    begin: reader.begin,
    readChanges: async (cursor) => {
      try {
        return await reader.readChanges(cursor);
      } catch (error) {
        return toFailure(error);
      }
    },
    send: sender.send,
    readSentTexts: sender.readSentTexts,
  };
}

// The failed answer that the source backs off on. Only a JMAPError's reason shows, because it never
// holds the token or the server's own text.
function toFailure(error: unknown): HostChanges {
  if (error instanceof JMAPError) {
    return {
      kind: 'failed',
      reason: error.message,
      ...(error.afterMs === null ? {} : { after: error.afterMs }),
    };
  }

  return { kind: 'failed', reason: 'Fastmail could not be read' };
}
