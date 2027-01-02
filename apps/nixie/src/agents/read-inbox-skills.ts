import type { WiredRead } from '@heynixie/kernel';
import type { ThreadSkills } from '@heynixie/skills';
import type { buildNixieAgents } from './build-nixie-agents.ts';

export async function readInboxSkills(
  wired: WiredRead,
  actorID: string | undefined,
  registry: ReturnType<typeof buildNixieAgents>,
): Promise<ThreadSkills> {
  const profile = actorID === undefined ? null : await registry.readByActor(wired, actorID);

  return profile?.kind === 'active' ? (profile.profile.skills ?? 'all') : null;
}
