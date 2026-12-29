import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { isCallThreadID } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Participant } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ThreadWorker } from '@heynixie/threads';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

interface InboxAgents {
  readonly registry: ReturnType<typeof buildNixieAgents>;
  readonly originalActorID: string;
  readonly readParticipation?: (
    wired: WiredRead,
    inboxID: string,
    mode?: 'current' | 'historical',
  ) => Promise<Participant | null>;
}

export async function readInboxWorker(
  wired: WiredRead,
  inboxID: string,
  cause: readonly SubjectRef[],
  agents: InboxAgents,
): Promise<ThreadWorker> {
  // A script runs on its own thread with the membership and authority of the inbox that started it.
  const isScript = cause.some(
    (subject) => subject.type === 'scripts.script' && subject.id === inboxID,
  );

  const askingInbox = isScript ? (findAskingThread(cause) ?? inboxID) : inboxID;

  const participant = await agents.readParticipation?.(wired, askingInbox);

  if (participant !== undefined && participant !== null) {
    const membership = { type: 'conversation.membership', id: participant.membershipID } as const;

    if (cause.some((subject) => subject.type === membership.type && subject.id !== membership.id)) {
      return { kind: 'held', reason: 'inconsistent-binding' };
    }

    const worker = await agents.registry.resolveWorker(wired, participant.agentID);

    return worker.kind === 'active' ? { ...worker, membership } : worker;
  }

  const historical = await agents.readParticipation?.(wired, askingInbox, 'historical');

  if (historical !== undefined && historical !== null) {
    return { kind: 'stopped' };
  }

  if (cause.some((subject) => subject.type === 'conversation.membership')) {
    return { kind: 'held', reason: 'missing-identity' };
  }

  const bound = cause.filter((subject) => subject.type === AGENT_SUBJECT_TYPE);

  const agentIDs = new Set(bound.map((subject) => subject.id));

  if (agentIDs.size > 1) {
    return { kind: 'held', reason: 'inconsistent-binding' };
  }

  const [agentID] = agentIDs;

  if (!readAgentsInstalled(wired)) {
    return agentID === undefined
      ? { kind: 'unmanaged' }
      : { kind: 'held', reason: 'missing-identity' };
  }

  if (agentID !== undefined) {
    return agents.registry.resolveWorker(wired, agentID);
  }

  if (inboxID !== CONVERSATION_THREAD_ID && !isCallThreadID(inboxID)) {
    return { kind: 'unmanaged' };
  }

  const original = await agents.registry.readByActor(wired, agents.originalActorID);

  return original.kind === 'missing'
    ? { kind: 'held', reason: 'missing-identity' }
    : agents.registry.resolveWorker(wired, original.identity.agentID);
}
