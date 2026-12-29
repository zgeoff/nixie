import type { WiredTx, WriteTx } from '@heynixie/kernel';
import type { NewThread } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import type { OrdinaryAgent, Participant } from './types.ts';

interface OpenThread {
  readonly agent: OrdinaryAgent;
  readonly model: string | null;
  readonly originalID?: string;
}

export async function writeThreadOpened(
  tx: WriteTx<ChatScope>,
  input: OpenThread,
  open: (wired: WiredTx, thread: NewThread) => Promise<void>,
): Promise<Participant> {
  const allocatedThread = tx.newSubject('conversation.thread');
  const thread = { ...allocatedThread, id: input.originalID ?? allocatedThread.id };
  const membership = tx.newSubject('conversation.membership');

  const participant = {
    threadID: thread.id,
    inboxID: input.originalID ?? tx.newID(),
    membershipID: membership.id,
    agentID: input.agent.agentID,
    model: input.model,
  };

  await tx.append({
    kind: ORDINARY_KINDS.opened,
    subject: thread,
  });

  await tx.append({
    kind: ORDINARY_KINDS.membershipOpened,
    subject: membership,
    clear: {
      threadID: participant.threadID,
      inboxID: participant.inboxID,
      agentID: participant.agentID,
      model: participant.model,
    },
  });

  await open(tx.wired, { id: participant.inboxID, cause: [membership] });

  return participant;
}
