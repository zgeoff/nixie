import { isCallThreadID } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { ThreadSkills } from '@heynixie/skills';
import type { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

interface SkillSources {
  readonly registry: ReturnType<typeof buildNixieAgents>;
  readonly tasked: Pick<ReturnType<typeof buildNixieTasks>, 'readTaskSkills'>;
}

export async function readInboxSkills(
  wired: WiredRead,
  threadID: string | null,
  actorID: string | undefined,
  sources: SkillSources,
): Promise<ThreadSkills> {
  const isMainOrCall =
    threadID !== null && (threadID === CONVERSATION_THREAD_ID || isCallThreadID(threadID));

  const taskSkills =
    threadID === null || isMainOrCall ? null : await sources.tasked.readTaskSkills(wired, threadID);

  if (taskSkills !== null) {
    return taskSkills;
  }

  const profile =
    actorID === undefined || !readAgentsInstalled(wired)
      ? null
      : await sources.registry.readByActor(wired, actorID);

  if (profile?.kind === 'active') {
    return profile.profile.skills ?? 'all';
  }

  return isMainOrCall ? 'all' : null;
}
