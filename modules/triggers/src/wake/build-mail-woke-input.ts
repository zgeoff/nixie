import type { RecordInput } from '@heynixie/log/records';
import { triggerMailWokeCodec } from '@heynixie/tasks/task';
import { wakeMatchSchema } from '../record/wake-match-schema';
import type { TriggerCoreContext, WakeRule } from '../types';

export interface WokeMail {
  // the sequence of the mail's arrival record
  readonly arrived: number;

  // the key of the mail's mailbox
  readonly mailbox: string;
  readonly messageID: string;
  readonly threadID: string;
  readonly receivedAt: number;
  readonly from: string;
  readonly subject: string;

  // a text's body, which a mail lacks
  readonly body?: string;
}

export interface MessageWake {
  readonly targetTaskID: string;
  readonly rules: readonly WakeRule[];

  // oldest first
  readonly mails: readonly WokeMail[];
}

// The inbox record of one wake. The sender and the subject of each mail go in its erasable fields.
export function buildMailWokeInput(
  core: Pick<TriggerCoreContext, 'definitions'>,
  wake: MessageWake,
): RecordInput {
  return {
    kind: triggerMailWokeCodec.kind,
    definitions: core.definitions(),
    thread: wake.targetTaskID,
    contentSource: 'untrusted',
    payload: triggerMailWokeCodec.encode({
      taskID: wake.targetTaskID,
      rules: wake.rules.map((rule) => ({
        ruleID: rule.ruleID,
        shortID: rule.shortID,
        match: wakeMatchSchema.parse(rule.match),
        expiresAt: rule.expiresAt,
      })),
      mails: wake.mails.map((mail) => ({
        arrived: mail.arrived,
        mailbox: mail.mailbox,
        messageID: mail.messageID,
        threadID: mail.threadID,
        receivedAt: mail.receivedAt,
      })),
    }),
    erasable: {
      mails: wake.mails.map((mail) => ({
        arrived: mail.arrived,
        from: mail.from,
        subject: mail.subject,
        ...(mail.body === undefined ? {} : { body: mail.body }),
      })),
    },
  };
}
