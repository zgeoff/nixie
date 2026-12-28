import { done, refuse } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import type { SendingAction } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type { ChatKit, ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { ASSIGNMENT_SUBJECT, CHAT_NAME, THREAD_KINDS } from '../constants.ts';
import { readBoundAgentID } from '../read-bound-agent-id.ts';
import { readCaller } from '../read-caller.ts';
import { readSubject } from '../read-subject.ts';
import { readThreadAccess } from '../read-thread-access.ts';
import { resolveRecipientInbox } from '../resolve-recipient-inbox.ts';
import type { Recipient } from '../resolve-recipient-inbox.ts';
import { sendInput } from '../schema/send-input.ts';
import type { SendInput } from '../schema/send-input.ts';
import { sendOutput } from '../schema/send-output.ts';
import { sendRefusal } from '../schema/send-refusal.ts';
import type { SendRefusal } from '../schema/send-refusal.ts';
import { readInboxRow } from '../state/read-inbox-row.ts';
import { readIsWaitCycle } from '../state/read-is-wait-cycle.ts';
import { readMembershipID } from '../state/read-membership-id.ts';
import { readParticipants } from '../state/read-participants.ts';
import { readReplyReaders } from '../state/read-reply-readers.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { Caller, CallerInbox, ThreadParts } from '../types.ts';
import { writeDeliveryLinked } from '../write-delivery-linked.ts';
import { writePostDelivered } from '../write-post-delivered.ts';
import { writePublication } from '../write-publication.ts';
import { writeWaitReleased } from '../write-wait-released.ts';
import { readReplyTarget } from './read-reply-target.ts';

const DESCRIPTION = [
  'Writes in a thread and returns the threadID and messageID.',
  'A message after the work there finished starts a follow-up in the same thread.',
  'To answer in the thread you are in, just reply.',
].join(' ');

const REFUSALS = {
  'not-found': 'There is no thread with that ID, or no such message in it.',
  unavailable: 'The agent in that thread cannot act now. Its history stays readable.',
  'own-thread': 'You are in that thread. Just reply.',
  'wait-without-check': 'Only work that can finish needs wait. Leave it out.',
  'wait-without-recipient': 'wait needs one recipient. Name a message with replyTo.',
  'wait-cycle': 'That thread waits to hear from you, so you cannot wait for it.',
  'wait-withheld': 'That work reports privately, so you would not hear how it ends.',
  'no-file': 'The message holds a file you can no longer open.',
  'too-many-files': 'The message holds more files of one kind than a message takes.',
} as const;

export function buildThreadSend(kit: ChatKit, parts: ThreadParts) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'threads_send',
    input: sendInput,
    output: sendOutput,
    refusal: sendRefusal,
    content: ['message'],
    describeRefusal: (refusal) => REFUSALS[refusal.kind],
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: async (asked, tx) => {
      const destination = await readDestination(tx, parts, asked.threadID);

      return {
        sentence: 'Write in a thread',
        fields: [
          { label: 'Thread', value: destination },
          ...(asked.message.trim() === '' ? [] : [{ label: 'Message', value: asked.message }]),
        ],
        approveLabel: 'Send',
      };
    },
    apply: async (tx, asked) => {
      const caller = await readCaller(tx, parts.options, {
        actorID: tx.action.actor.id,
        cause: tx.action.cause,
      });

      const sent = await writeThreadPost(tx, parts, caller, { asked, action: tx.action });

      return sent.kind === 'refused'
        ? refuse(sent.refusal)
        : done({ threadID: asked.threadID, messageID: sent.messageID });
    },
  });
}

// What the card calls the thread written in. The card is the user's, who may read every thread.
async function readDestination(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  threadID: string,
): Promise<string> {
  if (threadID === CONVERSATION_THREAD_ID) {
    return CHAT_NAME;
  }

  const thread = await readThreadRow(tx, threadID);

  if (thread === undefined) {
    return 'A thread that is not there';
  }

  const subject = await readSubject(tx, parts, threadID);

  return subject === '' ? 'A thread whose first message is forgotten' : subject;
}

interface Sending {
  readonly asked: SendInput;
  readonly action: SendingAction;
}

type Sent =
  | { readonly kind: 'sent'; readonly messageID: string }
  | { readonly kind: 'refused'; readonly refusal: SendRefusal };

async function writeThreadPost(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  sending: Sending,
): Promise<Sent> {
  const asked = sending.asked;

  const access = await readThreadAccess(tx, caller, asked.threadID);

  if (!access.isWritable) {
    return buildRefused('not-found');
  }

  const sender = caller.kind === 'inbox' ? caller.inbox : null;

  const recipients = await readRecipients(tx, parts, caller, asked);

  if (recipients === undefined) {
    return buildRefused('not-found');
  }

  if (recipients.length === 0) {
    return buildRefused('own-thread');
  }

  for (const recipient of recipients) {
    const agentID = await readBoundAgentID(tx, parts.options, recipient.membershipID);

    if (agentID === null) {
      return buildRefused('unavailable');
    }
  }

  const inboxIDs: string[] = [];

  for (const recipient of recipients) {
    const inboxID = await resolveRecipientInbox(tx, parts, recipient);

    inboxIDs.push(inboxID);
  }

  if (asked.wait === true) {
    const refusal = await readWaitRefusal(tx, sender, inboxIDs);

    if (refusal !== null) {
      return buildRefused(refusal);
    }
  }

  const copies: { readonly inboxID: string; readonly messageID: string }[] = [];

  for (const inboxID of inboxIDs) {
    const delivered = await writePostDelivered(tx, parts, {
      inboxID,
      threadID: asked.threadID,
      action: sending.action,
      sender,
      words: asked,
    });

    if (delivered.kind === 'no-file' || delivered.kind === 'too-many-files') {
      return { kind: 'refused', refusal: delivered };
    }

    if (delivered.kind !== 'accepted') {
      return buildRefused('unavailable');
    }

    copies.push({ inboxID, messageID: delivered.messageID });
  }

  const [first] = copies;

  invariant(first !== undefined, 'a post has a recipient');

  await writeSendPublished(tx, { sending, sender, copies, canonical: first });
  await writeSendWaits(tx, sender, inboxIDs, asked.wait === true);

  return { kind: 'sent', messageID: first.messageID };
}

type Refused = Exclude<SendRefusal, { readonly fileID: string }>['kind'];

function buildRefused(kind: Refused): Sent {
  return { kind: 'refused', refusal: { kind } };
}

// Every participant but the writer, and whoever wrote the message a reply answers. undefined when the
// writer has no such message to answer.
async function readRecipients(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  asked: SendInput,
): Promise<readonly Recipient[] | undefined> {
  const own = caller.kind === 'inbox' ? caller.inbox.membershipID : null;

  const participants = await readParticipants(tx, asked.threadID);

  const recipients = participants.filter((each) => each.membershipID !== own);

  if (asked.replyTo === undefined) {
    return recipients;
  }

  const author = await readReplyTarget(tx, parts, caller, {
    threadID: asked.threadID,
    messageID: asked.replyTo,
  });

  if (author === undefined) {
    return undefined;
  }

  const membershipID = author === null ? null : await readMembershipID(tx, author);

  if (
    author === null ||
    membershipID === null ||
    membershipID === own ||
    recipients.some((each) => each.membershipID === membershipID)
  ) {
    return recipients;
  }

  const row = await readInboxRow(tx, author);

  return [...recipients, { threadID: row?.thread_id ?? CONVERSATION_THREAD_ID, membershipID }];
}

async function readWaitRefusal(
  tx: WriteTx<ChatScope>,
  sender: CallerInbox | null,
  inboxIDs: readonly string[],
): Promise<Refused | null> {
  const row = sender?.row ?? null;

  if (sender === null || row?.kind !== 'check' || row.state !== 'open') {
    return 'wait-without-check';
  }

  const [recipient] = inboxIDs;

  if (recipient === undefined || inboxIDs.length !== 1) {
    return 'wait-without-recipient';
  }

  const target = await readInboxRow(tx, recipient);

  if (target !== undefined && target.report_thread_id !== null) {
    return 'wait-withheld';
  }

  const isCycle = await readIsWaitCycle(tx, {
    waiterInboxID: sender.inboxID,
    recipientInboxID: recipient,
  });

  return isCycle ? 'wait-cycle' : null;
}

interface SentPost {
  readonly sending: Sending;
  readonly sender: CallerInbox | null;
  readonly copies: readonly { readonly inboxID: string; readonly messageID: string }[];
  readonly canonical: { readonly inboxID: string; readonly messageID: string };
}

// The main chat's history is its own record, so only another thread publishes.
async function writeSendPublished(tx: WriteTx<ChatScope>, post: SentPost): Promise<void> {
  const threadID = post.sending.asked.threadID;
  const messageID = post.canonical.messageID;

  if (threadID !== CONVERSATION_THREAD_ID) {
    const participants = await readParticipants(tx, threadID);

    const readerIDs = participants.map((each) => each.membershipID);

    for (const copy of post.copies) {
      const row = await readInboxRow(tx, copy.inboxID);

      if (row !== undefined && row.thread_id === threadID) {
        const readers = await readReplyReaders(tx, row);

        readerIDs.push(...readers);
      }
    }

    await writePublication(tx, {
      threadID,
      messageID,
      inboxID: post.canonical.inboxID,
      senderInboxID: post.sender?.inboxID ?? null,
      assignmentID: null,
      turnID: null,
      audience: 'members',
      readerIDs: post.sender === null ? readerIDs : [...readerIDs, post.sender.membershipID],
    });
  }

  for (const copy of post.copies) {
    await writeDeliveryLinked(tx, {
      threadID,
      messageID,
      inboxID: copy.inboxID,
      copyMessageID: copy.messageID,
      senderKey: post.sending.action.id,
    });
  }
}

// A message back ends the recipient's wait for one, and wait starts the writer's.
async function writeSendWaits(
  tx: WriteTx<ChatScope>,
  sender: CallerInbox | null,
  inboxIDs: readonly string[],
  isWaiting: boolean,
): Promise<void> {
  if (sender === null) {
    return;
  }

  for (const waiterInboxID of inboxIDs) {
    await writeWaitReleased(tx, { waiterInboxID, recipientInboxID: sender.inboxID });
  }

  const [recipientInboxID] = inboxIDs;
  const row = sender.row;

  if (isWaiting && recipientInboxID !== undefined && row !== null) {
    await tx.append({
      kind: THREAD_KINDS.waitSet,
      subject: { type: ASSIGNMENT_SUBJECT, id: row.assignment_id },
      clear: { waiterInboxID: sender.inboxID, recipientInboxID },
    });
  }
}
