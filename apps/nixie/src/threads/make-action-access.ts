import { isCallThreadID } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Feature, HostPlan, SubjectRef, WiredRead } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import type { ThreadsOptions } from '@heynixie/threads';

export type CanReadAction = NonNullable<HostPlan<readonly Feature[]>['canReadAction']>;

export interface ActionAccessNeeds {
  // The host CLI, which is the user's own way in.
  readonly hostID: string;
  readonly isInboxID: (threadID: string) => boolean;

  // null for an inbox that is unknown or whose agent has no binding.
  readonly readInbox: (
    wired: WiredRead,
    inboxID: string,
  ) => Promise<{ readonly kind: 'chat' | 'check'; readonly isBlind: boolean } | null>;

  // Who may read a thread's record.
  readonly canReadRecord: NonNullable<ThreadsOptions['canReadRecord']>;

  // Whether that thread holds that message.
  readonly probeMessage: (
    wired: WiredRead,
    threadID: string,
    messageID: string,
  ) => Promise<boolean>;
}

// Which past actions a caller other than the user may read. An action says what it was given and
// found, so for another thread's the caller must be able to read every thread it touched.
export function makeActionAccess(needs: ActionAccessNeeds): CanReadAction {
  return async (wired, caller, action) => {
    if (caller.actorID === needs.hostID) {
      return true;
    }

    const threadID = findAskingThread(caller.cause);

    if (threadID === null) {
      return false;
    }

    // The thread was given all that its own actions took in and found, wherever they sent it.
    if (findAskingThread(action.cause) === threadID) {
      return true;
    }

    const touched = await readTouchedThreads(needs, wired, threadID, [
      ...action.cause,
      ...action.reads,
      ...action.sources,
    ]);

    if (touched === null) {
      return false;
    }

    const reader = await readReader(needs, wired, caller, threadID);

    // An action that no thread had a part in is the user's own affair.
    if (touched.size === 0) {
      return reader.isChatWithUser;
    }

    for (const other of touched) {
      const isReadable = await probeReadable(needs, wired, reader, other);

      if (!isReadable) {
        return false;
      }
    }

    return true;
  };
}

// The threads that the subjects name, with the one that holds each message they name, or null when a
// message can't be placed. An action may name a message and not its thread, so each message is looked
// for in the threads at hand, the caller's and the main chat.
async function readTouchedThreads(
  needs: ActionAccessNeeds,
  wired: WiredRead,
  callerThreadID: string,
  subjects: readonly SubjectRef[],
): Promise<ReadonlySet<string> | null> {
  const named = subjects
    .filter((subject) => subject.type === THREAD_SUBJECT_TYPE)
    .map((subject) => subject.id);

  const touched = new Set(named);
  const places = new Set([...named, callerThreadID, CONVERSATION_THREAD_ID]);

  const messages = new Set(
    subjects.filter((subject) => subject.type === 'threads.message').map((subject) => subject.id),
  );

  for (const messageID of messages) {
    const holder = await readHolder(needs, wired, places, messageID);

    if (holder === null) {
      return null;
    }

    touched.add(holder);
  }

  return touched;
}

async function readHolder(
  needs: ActionAccessNeeds,
  wired: WiredRead,
  places: ReadonlySet<string>,
  messageID: string,
): Promise<string | null> {
  for (const threadID of places) {
    const isHeld = await needs.probeMessage(wired, threadID, messageID);

    if (isHeld) {
      return threadID;
    }
  }

  return null;
}

interface Reader {
  readonly caller: Parameters<NonNullable<ThreadsOptions['canReadRecord']>>[1];

  // The thread the caller reads for.
  readonly threadID: string;

  // A chat with the user, which reads what other work did as the main chat always has.
  readonly isChatWithUser: boolean;

  // A blind review, which reads what its own thread did and nothing else.
  readonly isBlind: boolean;
}

// An inbox that can't be read is taken for a blind one.
async function readReader(
  needs: ActionAccessNeeds,
  wired: WiredRead,
  caller: Reader['caller'],
  threadID: string,
): Promise<Reader> {
  if (!needs.isInboxID(threadID)) {
    return { caller, threadID, isChatWithUser: isCallThreadID(threadID), isBlind: false };
  }

  const inbox = await needs.readInbox(wired, threadID);

  const isBlind = inbox === null || inbox.isBlind;

  return { caller, threadID, isChatWithUser: inbox?.kind === 'chat' && !isBlind, isBlind };
}

// Its own thread is the caller's to read. Another inbox is read only by an inbox or a call that the
// record's rule admits, and a task's own thread only by a chat with the user.
async function probeReadable(
  needs: ActionAccessNeeds,
  wired: WiredRead,
  reader: Reader,
  threadID: string,
): Promise<boolean> {
  if (threadID === reader.threadID) {
    return true;
  }

  if (reader.isBlind) {
    return false;
  }

  if (!needs.isInboxID(threadID)) {
    return reader.isChatWithUser;
  }

  const isAsker = needs.isInboxID(reader.threadID) || isCallThreadID(reader.threadID);

  if (!isAsker) {
    return false;
  }

  const isAdmitted = await needs.canReadRecord(wired, reader.caller, threadID);

  return isAdmitted;
}
