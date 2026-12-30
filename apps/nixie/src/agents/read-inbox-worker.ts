import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { isCallThreadID } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import type { ThreadWorker } from '@heynixie/threads';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

interface InboxAgents {
  readonly registry: ReturnType<typeof buildNixieAgents>;
  readonly originalActorID: string;
}

export async function readInboxWorker(
  wired: WiredRead,
  inboxID: string,
  cause: readonly SubjectRef[],
  agents: InboxAgents,
): Promise<ThreadWorker> {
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
