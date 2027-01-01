import type { WriteTx } from '@heynixie/kernel';
import type { SendingAction } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type { ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import type {
  DeliverOrdinary,
  MessageAbout,
  OrdinaryAuthor,
  OrdinaryReceipt,
  OrdinaryWords,
  Participant,
  ReplyAuthor,
} from './types.ts';

interface MessageInput {
  readonly threadID: string;
  readonly key: string;
  readonly author: OrdinaryAuthor;
  readonly words: OrdinaryWords;
  readonly recipients: readonly Participant[];
  readonly sourceInboxID?: string;
  readonly originThreadID?: string | null;
  readonly action?: SendingAction;
  readonly scheduleID?: string;
  readonly replyTo?: string;
  readonly turnID?: string;
  readonly sourceMessageID?: string;
  readonly replyAuthor?: ReplyAuthor;
  readonly dueAtMs?: number;
  readonly wakeAtMs?: number;
  readonly isOpening?: true;
  readonly isUserOnly?: true;
  readonly about?: MessageAbout;
  readonly wakeInboxIDs?: readonly string[];
}

export async function writeMessage(
  tx: WriteTx<ChatScope>,
  input: MessageInput,
  deliver: DeliverOrdinary,
) {
  const subject = tx.newSubject('conversation.message');

  const metadata = {
    author: input.author,
    originThreadID: input.originThreadID ?? null,
    scheduleID: input.scheduleID ?? null,
    replyTo: input.replyTo ?? null,
    turnID: input.turnID ?? null,
    sourceMessageID: input.sourceMessageID ?? null,
    sourceInboxID: input.sourceInboxID ?? null,
    sourceActionID: input.action?.id ?? null,
    recipientMembershipIDs: input.recipients.map((recipient) => recipient.membershipID),
    ...(input.about === undefined ? {} : { about: input.about }),
  };

  const replyAuthor = input.replyAuthor === undefined ? {} : { replyAuthor: input.replyAuthor };

  const posted = await tx.append({
    kind: ORDINARY_KINDS.posted,
    subject,
    clear: {
      threadID: input.threadID,
      receiptKey: tx.fingerprint(input.key),
      isOpening: input.isOpening === true,
      ...(input.isUserOnly === true ? { isUserOnly: true } : {}),
      ...metadata,
    },
    payload: { ...input.words, ...replyAuthor },
  });

  const delivery =
    input.recipients.length === 0 && (input.words.fileIDs?.length ?? 0) === 0
      ? ({ kind: 'accepted', wokenInboxIDs: [], wakeLimitReached: false } as const)
      : await deliver(tx.wired, {
          message: {
            messageID: subject.id,
            threadID: input.threadID,
            atMs: posted.atMs,
            seq: posted.seq,
            ...metadata,
            ...replyAuthor,
            words: input.words,
          },
          recipients: input.recipients,
          action: input.action ?? null,
          sourceInboxID: input.sourceInboxID ?? null,
          ...(input.dueAtMs === undefined ? {} : { dueAtMs: input.dueAtMs }),
          ...(input.wakeAtMs === undefined ? {} : { wakeAtMs: input.wakeAtMs }),
          ...(input.wakeInboxIDs === undefined ? {} : { wakeInboxIDs: input.wakeInboxIDs }),
          resetsWakeCount:
            input.author.kind === 'user' ||
            input.author.kind === 'feature' ||
            input.scheduleID !== undefined,
        });

  if (delivery.kind !== 'accepted') {
    return delivery;
  }

  invariant(
    delivery.wokenInboxIDs.every((id) =>
      input.recipients.some((recipient) => recipient.inboxID === id),
    ),
    'a wake must name an inbox that received the post',
  );

  invariant(
    !delivery.wakeLimitReached || delivery.wokenInboxIDs.length === 0,
    'a capped post cannot wake an inbox',
  );

  const receipt: OrdinaryReceipt = {
    threadID: input.threadID,
    messageID: subject.id,
    wakes: delivery.wokenInboxIDs.length > 0,
    wakeLimitReached: delivery.wakeLimitReached,
  };

  await tx.append({
    kind: ORDINARY_KINDS.delivered,
    subject,
    clear: { wakes: receipt.wakes, wakeLimitReached: receipt.wakeLimitReached },
  });

  if (receipt.wakeLimitReached) {
    await tx.append({
      kind: ORDINARY_KINDS.posted,
      subject: tx.newSubject('conversation.message'),
      clear: {
        threadID: input.threadID,
        receiptKey: tx.fingerprint(`wake-limit/${subject.id}`),
        isOpening: false,
        isUserOnly: true,
        author: { kind: 'feature', feature: 'conversation' },
        originThreadID: null,
        scheduleID: null,
        replyTo: subject.id,
        turnID: null,
        sourceMessageID: null,
        sourceInboxID: null,
        sourceActionID: null,
        recipientMembershipIDs: [],
      },
      payload: {
        text: 'The agent posted a message and reached the wake limit. No agent woke for the post.',
      },
    });
  }

  return { kind: 'accepted', receipt, wokenInboxIDs: delivery.wokenInboxIDs } as const;
}
