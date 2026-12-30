import type { WiredTx, WriteTx } from '@heynixie/kernel';
import type { NewThread } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import type { Participant } from './types.ts';

interface NewMembership {
  readonly threadID: string;
  readonly agentID: string;
  readonly model: string | null;
  readonly inboxID?: string;
}

export async function writeMembershipOpened(
  tx: WriteTx<ChatScope>,
  input: NewMembership,
  open: (wired: WiredTx, thread: NewThread) => Promise<void>,
): Promise<Participant> {
  const membership = tx.newSubject('conversation.membership');

  const participant = {
    threadID: input.threadID,
    inboxID: input.inboxID ?? tx.newID(),
    agentID: input.agentID,
    model: input.model,
  };

  await tx.append({
    kind: ORDINARY_KINDS.membershipOpened,
    subject: membership,
    clear: participant,
  });

  // The thread stands in the cause too, so one hold on it pauses every agent that takes part.
  await open(tx.wired, {
    id: participant.inboxID,
    cause: [membership, { type: 'conversation.thread', id: input.threadID }],
  });

  return { ...participant, membershipID: membership.id };
}
