import type { CallsOptions } from '@heynixie/calls';
import type { WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { CallParentReads } from './types.ts';

type ResolveRingParent = CallsOptions['resolveRingParent'];

// A ring belongs to the thread that the inbox which asks, or the script it started, works in.
export async function resolveRingParent(
  reads: CallParentReads,
  wired: WiredRead,
  action: Parameters<ResolveRingParent>[1],
): ReturnType<ResolveRingParent> {
  const inboxID = findAskingThread(action.cause);

  const participant =
    inboxID === null ? null : await reads.ordinary.readParticipation(wired, inboxID);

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
