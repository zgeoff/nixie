import type { UseLimit, WriteTx } from '@heynixie/kernel';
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

  // The only servers' tools it may use, beside the limits of the inbox that asked.
  readonly onlyUses: readonly UseLimit[];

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

  const operations = await readRunOperations(tx, parts, inboxID, inbox);

  await parts.chat.begin(tx.wired, inboxID, {
    run: assignment,
    ...(operations === null ? {} : { operations }),
    onlyUses: inbox.onlyUses,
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
      onlyUses: inbox.onlyUses.map((limit) => ({ type: limit.type, in: [...limit.in] })),
    },
  });

  return { inboxID, assignmentID: assignment.id };
}

// A follow-up runs with what is left of its limit. A tool removed since the work before would
// otherwise stop the run, and with it every message to the thread. The inbox keeps the whole limit.
async function readRunOperations(
  tx: WriteTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  inboxID: string,
  inbox: NewInbox,
): Promise<readonly string[] | null> {
  if (inbox.continuesInboxID === null || inbox.operations === null) {
    return inbox.operations;
  }

  const allowed = await parts.chat.readAllowed(tx.wired, inboxID);

  return inbox.operations.filter((name) => allowed?.operations.includes(name) === true);
}
