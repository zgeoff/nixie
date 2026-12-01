import type { DeferredToolGroup } from '@heynixie/prompts';
import type { ConversationRun } from '../types';

// Reads the groups that the prompt lists as tools to load with a search. A profile outside Claude
// loads every tool in full, and so does a harness that is not the Agent SDK.
export function readDeferredTools(
  run: Pick<ConversationRun, 'turnProfile' | 'readToolGroups'>,
): Promise<readonly DeferredToolGroup[] | undefined> {
  const profile = run.turnProfile;

  if (profile.harness !== 'agent-sdk' || profile.requestRewrite !== null) {
    return Promise.resolve(undefined);
  }

  return run.readToolGroups?.() ?? Promise.resolve(undefined);
}
