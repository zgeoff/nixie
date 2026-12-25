import { buildV1Record } from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';

export interface V1MailSeed {
  // the row of v1's table
  readonly row: {
    readonly mailID: string;
    readonly shortID: string;
    readonly threadShortID: string;
    readonly direction: 'in' | 'out';
    readonly receivedAtMs: number;
    readonly isUnread: boolean;
    readonly sequence: number;
  };

  // the record that holds the words
  readonly record: V1SealedRecord;
}

interface V1MailContents extends Partial<V1MailSeed['row']> {
  readonly sequence: number;

  // the words that differ from the ones below, as v1 names them
  readonly words?: Readonly<Record<string, unknown>>;
  readonly attachments?: readonly Uint8Array[];
}

// A mail as v1 stored it: an unread one from Sam unless told otherwise, alone in its thread. Its record
// was written a second before the next one, as each test record is.
export function buildV1Mail(mail: V1MailContents): V1MailSeed {
  const number = String(mail.sequence);
  const direction = mail.direction ?? 'in';

  return {
    row: {
      mailID: mail.mailID ?? `m-${number}`,
      shortID: mail.shortID ?? `ma${number}`,
      threadShortID: mail.threadShortID ?? `th${number}`,
      direction,
      receivedAtMs: mail.receivedAtMs ?? mail.sequence * 1000 - 500,
      isUnread: mail.isUnread ?? direction === 'in',
      sequence: mail.sequence,
    },
    record: {
      record: buildV1Record({
        sequence: mail.sequence,
        kind: direction === 'in' ? 'mail.received' : 'mail.sent',
        thread: null,
      }),
      keyID: `a1a10000-0000-4000-8000-${number.padStart(12, '0')}`,
      content: JSON.stringify({
        from: direction === 'in' ? 'sam@example.org' : 'nixie@mail.example',
        to: [direction === 'in' ? 'nixie@mail.example' : 'sam@example.org'],
        ...(direction === 'in' ? { cc: [], html: '' } : {}),
        subject: 'Seeds',
        text: 'Which beans do you want?',
        attachments: [],
        messageIDHeader: `mail-${number}@example.org`,
        references: [],
        ...mail.words,
      }),
      attachments: mail.attachments ?? [],
    },
  };
}
