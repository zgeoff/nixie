import type { CallsOptions } from '@heynixie/calls';
import type { WiredRead } from '@heynixie/kernel';
import { pickCallParent } from './pick-call-parent.ts';
import type { CallParentReads } from './types.ts';

type ResolveCallParent = CallsOptions['resolveCallParent'];

// A call that the user starts belongs to the thread it names, with one of its active agents.
export async function resolveCallParent(
  reads: CallParentReads,
  wired: WiredRead,
  ask: Parameters<ResolveCallParent>[1],
): ReturnType<ResolveCallParent> {
  const ordinary = reads.ordinary;

  if (!(await ordinary.readHasThread(wired, ask.threadID))) {
    return { kind: 'unknown-thread' };
  }

  const participants = await ordinary.readParticipants(wired, ask.threadID);

  const present = await Promise.all(
    participants.map(async (participant) => {
      const agent = await reads.registry.readAgent(wired, participant.agentID);

      return agent.kind === 'active'
        ? [
            {
              agentID: participant.agentID,
              inboxID: participant.inboxID,
              name: agent.profile.name,
            },
          ]
        : [];
    }),
  );

  return pickCallParent(ask.threadID, present.flat(), ask.agentID);
}
