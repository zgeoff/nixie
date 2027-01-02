import type { WiredTx, WriteTx } from '@heynixie/kernel';
import type { NewThread } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import type { OrdinaryAgent, Participant } from './types.ts';
import { writeMembershipOpened } from './write-membership-opened.ts';

interface OpenThread {
  readonly agent: OrdinaryAgent;
  readonly model: string | null;
}

export async function writeThreadOpened(
  tx: WriteTx<ChatScope>,
  input: OpenThread,
  open: (wired: WiredTx, thread: NewThread) => Promise<void>,
): Promise<Participant> {
  const thread = tx.newSubject('conversation.thread');

  await tx.append({ kind: ORDINARY_KINDS.opened, subject: thread });

  return writeMembershipOpened(
    tx,
    {
      threadID: thread.id,
      agentID: input.agent.agentID,
      model: input.model,
    },
    open,
  );
}
