import { readMessageTimeZone } from '@heynixie/connectors/time';
import type { LogRecord } from '@heynixie/log/records';
import { readRecordAttachmentSizes, readRecordAttachments } from '@heynixie/log/records';
import { inboxKinds, isInboxRecord, ownerMessageCodec } from '@heynixie/tasks/inbox';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ApprovedReply } from '@heynixie/tools/run';
import type { InboxMessage } from '@heynixie/wire/guest';
import type { TaskMessageView } from '../task/render-task-message';
import type { GapReader, ImageTally, MessageTimeOptions, TurnGaps } from '../types';
import { isPastImageBudget } from '../utils/is-past-image-budget';
import { mergeImageTallies } from '../utils/merge-image-tallies';
import { isInOpeningStatus } from './is-in-opening-status';
import { isSilentRecord } from './is-silent-record';
import { isToldWaitNotice } from './is-told-wait-notice';
import { readActionResult } from './read-action-result';
import { readApprovalTime } from './read-approval-time';
import { readImageTally } from './read-image-tally';
import { readReminder } from './read-reminder';
import { toInboxMessage } from './to-inbox-message';

// What reading a record needs: the log, and the reader of the version that a fire pins.
export type InboxContext = Pick<TasksContext, 'log' | 'readDefinitionVersion'>;

export interface InboxRead {
  readonly times: MessageTimeOptions;
  readonly view: TaskMessageView;

  readonly imageBudget: ImageTally;

  // the images the request already carries before the read adds any, which a read inside a rebuilt
  // transcript counts against the budget, so it holds back a message the images would push past it
  readonly carriedImages?: ImageTally;

  // the most characters of an approved call's own result text that the read keeps
  readonly maxResultChars?: number;

  // set when the reader leaves out the images of a message whose images alone pass the budget, so
  // such a message takes none of it
  readonly isOversizedLeftOut?: true;

  // What the call of an action returned, by the sequence of the action's outcome record. No record
  // keeps an image or every result in full, so only the step that ran the call has them.
  readonly replies?: ReadonlyMap<number, ApprovedReply>;

  // reads the gaps that the first message of the read shows
  readonly gaps?: GapReader;

  // the wait notices that a turn's opening told, which the read takes with no text
  readonly toldWaitNotices?: ReadonlySet<number>;
  readonly surroundingsVersion?: number;
}

const noneTold: ReadonlySet<number> = new Set();

export interface InboxMessages {
  // the records that the read took, in order: each one that has a message, and each silent one
  readonly records: readonly LogRecord[];
  readonly messages: readonly InboxMessage[];

  // the records among them that render no message of their own, which the host acknowledges itself:
  // the silent ones, and every settlement after the first that its note carries
  readonly silent: readonly LogRecord[];

  // the place among the messages of each one whose images the read left out, which holds each
  // image's marker and type and none of its bytes
  readonly leftOut: readonly number[];
}

const noImages: ImageTally = { bytes: 0, count: 0 };

export async function readInboxMessages(
  context: InboxContext,
  records: readonly LogRecord[],
  read: InboxRead,
): Promise<InboxMessages> {
  const taken: LogRecord[] = [];
  const messages: InboxMessage[] = [];
  const silent: LogRecord[] = [];
  const leftOut: number[] = [];
  let spent: ImageTally = read.carriedImages ?? { bytes: 0, count: 0 };
  const groups = groupSettlements(records.filter((record) => isInboxRecord(record)));

  for (const group of groups) {
    const [record] = group;

    if (
      isInOpeningStatus(record, read.surroundingsVersion) ||
      isSilentRecord(record) ||
      isToldWaitNotice(record, read.toldWaitNotices ?? noneTold)
    ) {
      taken.push(record);
      silent.push(record);
      continue;
    }

    // the images are sized before any is read, so a message the batch stops before reads none
    const reply = read.replies?.get(record.sequence) ?? null;

    const tally = await readImageTally(context, record, reply);

    const isLeftOut = isImageLeftOut(tally, read);
    const images = isLeftOut ? noImages : tally;

    if (
      isPastImageBudget(spent, images, read.imageBudget) &&
      (messages.length > 0 || spent.count > 0)
    ) {
      return { records: sortBySequence(taken), messages, silent, leftOut };
    }

    const gaps = messages.length === 0 ? await read.gaps?.(record) : undefined;

    const message = await readInboxMessage(context, record, read, {
      gaps,
      settled: group,
      isLeftOut,
    });

    spent = mergeImageTallies(spent, images);

    const [, ...followers] = group;

    if (isLeftOut) {
      leftOut.push(messages.length);
    }

    taken.push(...group);
    silent.push(...followers);
    messages.push(message);
  }

  return { records: sortBySequence(taken), messages, silent, leftOut };
}

// The settlements that land before a wake read as one note, so all of them are one group, even when
// an owner message sits between them. The note stands where the first settlement stands. Any other
// record is a group of its own.
function groupSettlements(
  records: readonly LogRecord[],
): readonly (readonly [LogRecord, ...LogRecord[]])[] {
  const groups: [LogRecord, ...LogRecord[]][] = [];
  let note: [LogRecord, ...LogRecord[]] | undefined;

  for (const record of records) {
    if (record.kind !== 'proposals.settled') {
      groups.push([record]);
    } else if (note === undefined) {
      note = [record];

      groups.push(note);
    } else {
      note.push(record);
    }
  }

  return groups;
}

// A reader that leaves out the images of a message whose images alone pass the budget takes none
// of their bytes, and the message takes none of the budget.
function isImageLeftOut(tally: ImageTally, read: InboxRead): boolean {
  return read.isOversizedLeftOut === true && isPastImageBudget(noImages, tally, read.imageBudget);
}

function sortBySequence(records: readonly LogRecord[]): readonly LogRecord[] {
  return records.toSorted((first, second) => first.sequence - second.sequence);
}

interface MessageExtra {
  readonly gaps: TurnGaps | undefined;

  // the records the message stands for, the first being the one it reads
  readonly settled: readonly [LogRecord, ...LogRecord[]];

  // the read leaves the message's images out, so it reads none of their bytes
  readonly isLeftOut: boolean;
}

async function readInboxMessage(
  context: InboxContext,
  record: LogRecord,
  read: Pick<InboxRead, 'times' | 'view' | 'replies' | 'maxResultChars'>,
  extra: MessageExtra,
): Promise<InboxMessage> {
  const gaps = extra.gaps;

  const reminder = await readReminder(context, record, read.times.defaultZone);

  const result = await readActionResult(
    context,
    record,
    read.replies?.get(record.sequence) ?? null,
    {
      isImageLeftOut: extra.isLeftOut,
      ...(read.maxResultChars === undefined ? {} : { maxChars: read.maxResultChars }),
    },
  );

  const approvedAt = await readApprovalTime(context, record);
  const kindExtra = await inboxKinds.byKind(record.kind)?.read?.(context, record);

  if (ownerMessageCodec.tryDecodePartial(record.payload)?.images === undefined) {
    const zone =
      record.kind === 'spend.wait_notice' ? await readMessageTimeZone(context.log) : null;

    const times = zone === null ? read.times : { ...read.times, defaultZone: zone };

    return toInboxMessage(record, times, read.view, {
      attachments: [],
      reminder,
      result,
      approvedAt,
      kindExtra,
      settled: extra.settled,
      ...(gaps === undefined ? {} : { gaps }),
    });
  }

  const bytes = extra.isLeftOut
    ? await readUnreadAttachments(context, record)
    : await readMessageAttachments(context, record);

  return toInboxMessage(record, read.times, read.view, {
    attachments: bytes,
    reminder,
    result,
    approvedAt,
    ...(gaps === undefined ? {} : { gaps }),
  });
}

// an empty stand-in for each attachment, so the message keeps each image's marker and type
async function readUnreadAttachments(
  context: InboxContext,
  record: LogRecord,
): Promise<readonly Uint8Array[]> {
  const sizes = await readRecordAttachmentSizes(context.log, [record.sequence]);

  return (sizes.get(record.sequence) ?? []).map(() => new Uint8Array(0));
}

async function readMessageAttachments(
  context: InboxContext,
  record: LogRecord,
): Promise<readonly Uint8Array[]> {
  const attachments = await readRecordAttachments(context.log, [record.sequence]);

  const attached = attachments.get(record.sequence);

  return attached?.status === 'readable' ? attached.attachments : [];
}
