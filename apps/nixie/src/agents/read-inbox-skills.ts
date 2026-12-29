import { isCallThreadID } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { ThreadSkills } from '@heynixie/skills';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

export async function readInboxSkills(
  wired: WiredRead,
  threadID: string | null,
  actorID: string | undefined,
  registry: ReturnType<typeof buildNixieAgents>,
): Promise<ThreadSkills> {
  const isMainOrCall =
    threadID !== null && (threadID === CONVERSATION_THREAD_ID || isCallThreadID(threadID));

  const profile =
    actorID === undefined || !readAgentsInstalled(wired)
      ? null
      : await registry.readByActor(wired, actorID);

  if (profile?.kind === 'active') {
    return profile.profile.skills ?? 'all';
  }

  return isMainOrCall ? 'all' : null;
}
