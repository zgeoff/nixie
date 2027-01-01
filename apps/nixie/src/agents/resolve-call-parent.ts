import type { CallsOptions } from '@heynixie/calls';
import type { createConversation } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { pickCallParent } from './pick-call-parent.ts';

type ResolveCallParent = CallsOptions['resolveCallParent'];

interface CallParentReads {
  readonly ordinary: NonNullable<ReturnType<typeof createConversation>['ordinary']>;
  readonly registry: ReturnType<typeof buildNixieAgents>;
}

// A call the user starts names its thread. A ring belongs to the thread that the inbox which asks,
// or the script it started, works in.
export async function resolveCallParent(
  reads: CallParentReads,
  wired: WiredRead,
  ask: Parameters<ResolveCallParent>[1],
): ReturnType<ResolveCallParent> {
  const ordinary = reads.ordinary;

  if (ask.startedBy === 'nixie') {
    const inboxID = findAskingThread(ask.action.cause);
    const participant = inboxID === null ? null : await ordinary.readParticipation(wired, inboxID);

    if (participant === null) {
      return { kind: 'no-thread' };
    }

    const agent = await reads.registry.readAgent(wired, participant.agentID);

    return agent.kind === 'active'
      ? {
          kind: 'found',
          threadID: participant.threadID,
          agentID: participant.agentID,
          agentInboxID: participant.inboxID,
        }
      : { kind: 'no-agent' };
  }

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
