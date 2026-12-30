import type { ThreadAgent } from '../../../system/modules/types.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';

export function useThreadAgents(): readonly ThreadAgent[] {
  const agents: ThreadAgent[] = [];

  // The installed modules stay in the same order while the app runs.
  for (const module of useWebModules()) {
    if (module.useThreadAgents !== undefined) {
      agents.push(...module.useThreadAgents());
    }
  }

  return agents;
}
