import type { DeferredToolGroup } from '@heynixie/prompts';
import { match } from 'ts-pattern';
import type { ConversationRun } from '../types';
import { isLoopToolSearch } from '../utils/is-loop-tool-search';

// Reads the groups that the prompt lists as tools to load with a search: for a Claude profile on
// the Agent SDK, and for a loop profile with tool search on. Every other profile loads every tool
// in full.
export function readDeferredTools(
  run: Pick<ConversationRun, 'profile' | 'turnProfile' | 'readToolGroups'>,
): Promise<readonly DeferredToolGroup[] | undefined> {
  const isListed = match(run.turnProfile)
    .with({ harness: 'agent-sdk' }, (profile) => profile.requestRewrite === null)
    .with({ harness: 'loop' }, () => isLoopToolSearch(run.profile))
    .with({ harness: 'codex' }, () => false)
    .exhaustive();

  if (!isListed) {
    return Promise.resolve(undefined);
  }

  return run.readToolGroups?.() ?? Promise.resolve(undefined);
}
