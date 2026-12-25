import type { ImportRecord } from '@heynixie/events/import';
import {
  MAIL_KINDS,
  MAIL_SUBJECT_TYPE,
  MOST_LISTED,
  THREAD_SUBJECT_TYPE,
  toMessageDigest,
} from '@heynixie/mail';
import type { QueuedPayload, ReceivedPayload } from '@heynixie/mail';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { resolveAttachmentType } from './resolve-attachment-type.ts';
import type { V1Mail } from './types.ts';

interface RecordParts {
  readonly mailboxID: string;

  // The file of each attachment, in their order, or null for one that v1 didn't keep.
  readonly fileIDs: readonly (string | null)[];
  readonly newID: () => string;
}

const MAIL_FEATURE = 'mail';

// The events that a live nixie would have written for the mail: its thread when it is the first of it,
// and then its arrival and its opening, or its send.
export function buildMailRecords(
  mail: V1Mail,
  parts: RecordParts,
  target: Pick<StagedStore, 'actors' | 'fingerprint'>,
): readonly ImportRecord[] {
  const subject = { type: MAIL_SUBJECT_TYPE, id: mail.mailID };

  const digestOf = (messageID: string) =>
    toMessageDigest({ fingerprint: (text) => target.fingerprint(MAIL_FEATURE, text) }, messageID);

  const clear = {
    threadID: mail.threadID,
    mailboxID: parts.mailboxID,
    messageDigest: mail.messageID === null ? null : digestOf(mail.messageID),
    atMs: mail.atMs,
  };

  const words: QueuedPayload = {
    from: mail.from,
    to: mail.to.slice(0, MOST_LISTED),
    subject: mail.subject,
    text: mail.text,
    attachments: mail.attachments.slice(0, MOST_LISTED).map((attachment, position) => ({
      name: attachment.name,
      mediaType: resolveAttachmentType(attachment.name),
      bytes: attachment.bytes,
      fileID: parts.fileIDs[position] ?? null,
    })),
    messageID: mail.messageID,
    references: [...mail.references],
  };

  const base = { atMs: mail.keptAtMs, subject, references: [] };
  const empty = { kind: 'present', payload: {} } as const;

  const thread: readonly ImportRecord[] = mail.startsThread
    ? [
        {
          ...base,
          eventID: parts.newID(),
          actorID: target.actors.systemID,
          kind: MAIL_KINDS.threadStarted,
          subject: { type: THREAD_SUBJECT_TYPE, id: mail.threadID },
          shortID: mail.threadShortID,
          clear: {},
          content: empty,
        },
      ]
    : [];

  if (mail.direction === 'out') {
    return [
      ...thread,
      {
        ...base,
        eventID: parts.newID(),
        actorID: target.actors.assistantID,
        kind: MAIL_KINDS.queued,
        shortID: mail.shortID,
        clear,
        content: { kind: 'present', payload: { ...words } },
      },
      {
        ...base,
        eventID: parts.newID(),
        actorID: target.actors.systemID,
        kind: MAIL_KINDS.sent,
        clear: { hostID: mail.hostID },
        content: empty,
      },
    ];
  }

  const received: ReceivedPayload = {
    ...words,
    toTotal: mail.to.length,
    cc: mail.cc.slice(0, MOST_LISTED),
    ccTotal: mail.cc.length,
    html: mail.html,
    isCut: false,
    attachmentsTotal: mail.attachments.length,
  };

  const opened: readonly ImportRecord[] = mail.isUnread
    ? []
    : [
        {
          ...base,
          eventID: parts.newID(),
          actorID: target.actors.assistantID,
          kind: MAIL_KINDS.opened,
          clear: {},
          content: empty,
        },
      ];

  return [
    ...thread,
    {
      ...base,
      eventID: parts.newID(),
      actorID: target.actors.systemID,
      kind: MAIL_KINDS.received,
      shortID: mail.shortID,
      clear: { ...clear, hostID: mail.hostID },
      content: { kind: 'present', payload: { ...received } },
    },
    ...opened,
  ];
}
