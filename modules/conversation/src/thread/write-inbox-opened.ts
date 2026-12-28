import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { ASSIGNMENT_SUBJECT, INBOX_PREFIX, THREAD_KINDS } from './constants.ts';
import type { ThreadParts } from './types.ts';

export interface NewInbox {
  readonly threadID: string;
  readonly membershipID: string;
  readonly kind: 'chat' | 'check';
  readonly continuesInboxID: string | null;
  readonly returnInboxID: string | null;
  readonly returnWake: boolean;
  readonly reportThreadID: string | null;
  readonly isBlind: boolean;

  // What the inbox is narrowed to, or null for all its kind may.
  readonly operations: readonly string[] | null;

  // The inbox whose agent asked for the work, which may not be given more than it.
  readonly startedBy: string | null;
}

export interface OpenedInbox {
  readonly inboxID: string;
  readonly assignmentID: string;
}

// Opens a runner thread for one assignment. Its run is the assignment, so each action names it.
export async function writeInboxOpened(
  tx: WriteTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  inbox: NewInbox,
): Promise<OpenedInbox> {
  const inboxID = `${INBOX_PREFIX}${tx.newID()}`;
  const assignment = tx.newSubject(ASSIGNMENT_SUBJECT);

  await parts.chat.open(tx.wired, {
    id: inboxID,
    cause: [],
    ...(inbox.startedBy === null ? {} : { startedBy: inbox.startedBy }),
  });

  await parts.chat.begin(tx.wired, inboxID, {
    run: assignment,
    ...(inbox.operations === null ? {} : { operations: inbox.operations }),
  });

  await tx.append({
    kind: THREAD_KINDS.inboxOpened,
    subject: assignment,
    clear: {
      inboxID,
      threadID: inbox.threadID,
      membershipID: inbox.membershipID,
      kind: inbox.kind,
      continuesInboxID: inbox.continuesInboxID,
      returnInboxID: inbox.returnInboxID,
      returnWake: inbox.returnWake,
      reportThreadID: inbox.reportThreadID,
      isBlind: inbox.isBlind,
      operations: inbox.operations === null ? null : [...inbox.operations],
    },
  });

  return { inboxID, assignmentID: assignment.id };
}
