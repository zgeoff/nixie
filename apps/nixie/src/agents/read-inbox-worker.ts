import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import type { Participant } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ThreadWorker } from '@heynixie/threads';
import type { ReadCallParent } from '../types.ts';
import type { buildNixieAgents } from './build-nixie-agents.ts';

interface InboxAgents {
  readonly registry: Pick<ReturnType<typeof buildNixieAgents>, 'resolveWorker'>;
  readonly readCallParent: ReadCallParent;
  readonly readParticipation: (
    wired: WiredRead,
    inboxID: string,
    mode?: 'current' | 'historical',
  ) => Promise<Participant | null>;
}

type InboxWorker = ThreadWorker & Awaited<ReturnType<InboxAgents['registry']['resolveWorker']>>;

export async function readInboxWorker(
  wired: WiredRead,
  inboxID: string,
  cause: readonly SubjectRef[],
  agents: InboxAgents,
): Promise<InboxWorker> {
  const asking = findAskingThread(cause) ?? inboxID;
  const call = cause.some((subject) => subject.type === 'calls.call');
  const parent = call ? await agents.readCallParent(wired, asking) : null;

  if (call && parent === null) {
    return { kind: 'held', reason: 'missing-identity' };
  }

  // A call keeps its own participants. Sending anything to its parent still requires live membership.
  const inbox = parent?.agentInboxID ?? asking;
  const mode = call ? 'historical' : 'current';

  const participant = await agents.readParticipation(wired, inbox, mode);

  if (participant === null) {
    const earlier = await agents.readParticipation(wired, inbox, 'historical');

    return earlier === null ? { kind: 'held', reason: 'missing-identity' } : { kind: 'stopped' };
  }

  const membership = { type: 'conversation.membership', id: participant.membershipID };

  const inconsistent = cause.some(
    (subject) =>
      (subject.type === membership.type && subject.id !== membership.id) ||
      (subject.type === AGENT_SUBJECT_TYPE && subject.id !== participant.agentID),
  );

  if (inconsistent || (parent !== null && participant.threadID !== parent.threadID)) {
    return { kind: 'held', reason: 'inconsistent-binding' };
  }

  const worker = await agents.registry.resolveWorker(wired, participant.agentID);

  return worker.kind === 'active' && !call ? { ...worker, membership } : worker;
}
