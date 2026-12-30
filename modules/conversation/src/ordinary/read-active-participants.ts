import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readParticipants } from './read-participants.ts';
import type { OrdinaryOptions, Participant } from './types.ts';

// The participants who can still take a turn. An agent that you retired keeps its place in the
// thread, and nothing sent there reaches it.
export async function readActiveParticipants(
  tx: ReadTx<ChatScope>,
  threadID: string,
  readAgentName: OrdinaryOptions['readAgentName'],
): Promise<Participant[]> {
  const participants = await readParticipants(tx, threadID);

  const active = await Promise.all(
    participants.map(async (participant) => {
      const name = await readAgentName(tx.wired, participant.agentID);

      return name === null ? [] : [participant];
    }),
  );

  return active.flat();
}
