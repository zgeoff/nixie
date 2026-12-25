import { field } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { writeSeen } from '../../items/write-seen.ts';
import type { GoogleScope } from '../../types.ts';
import { MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { MailFacts } from './mail-facts.ts';

export interface SeenMail {
  readonly accountID: string;
  readonly googleID: string;
  readonly facts: MailFacts;

  // The ID that nixie gave the mail before it went, for one that nixie sent.
  readonly messageID?: string;
}

const messageID = field.id(MESSAGE_SUBJECT_TYPE);
const threadID = field.id(THREAD_SUBJECT_TYPE);

// Keeps the facts of a mail and of its thread, and returns nixie's IDs of both. The headers of a mail
// never change, so neither does its version.
export async function writeSeenMail(tx: WriteTx<GoogleScope>, mail: SeenMail, keepSeenMs: number) {
  const message = await writeSeen(
    tx,
    {
      type: MESSAGE_SUBJECT_TYPE,
      accountID: mail.accountID,
      googleID: mail.googleID,
      version: '1',
      facts: mail.facts,
    },
    keepSeenMs,
    mail.messageID,
  );

  const thread = await writeSeen(
    tx,
    {
      type: THREAD_SUBJECT_TYPE,
      accountID: mail.accountID,
      googleID: mail.facts.threadGoogleID,
      version: '1',
      facts: {},
    },
    keepSeenMs,
  );

  return { messageID: messageID.parse(message), threadID: threadID.parse(thread) };
}
