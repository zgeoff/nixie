import type { AgentRead } from '@heynixie/agents';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

export function readOriginalProfile(
  wired: WiredRead,
  inboxID: string,
  registry: ReturnType<typeof buildNixieAgents>,
  actorID: string,
): Promise<AgentRead | null> {
  return inboxID === CONVERSATION_THREAD_ID && readAgentsInstalled(wired)
    ? registry.readByActor(wired, actorID)
    : Promise.resolve(null);
}
