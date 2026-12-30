import type { ThreadAgentsRead } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { collectAgentChoices } from './collect-agent-choices.ts';
import type { AgentChoice } from './rule-form/types.ts';

export interface AgentChoices {
  readonly agents: readonly AgentChoice[];

  // whether the agents have loaded or failed, so a draft can be made from them
  readonly isSettled: boolean;
}

// The agents that a rule can be written for, from whichever module lists them.
export function useAgentChoices(): AgentChoices {
  const reads: ThreadAgentsRead[] = [];

  // The installed modules stay in the same order while the app runs.
  for (const module of useWebModules()) {
    if (module.useThreadAgents !== undefined) {
      reads.push(module.useThreadAgents());
    }
  }

  return {
    agents: collectAgentChoices(reads.flatMap((read) => read.agents ?? [])),
    isSettled: reads.every((read) => read.agents !== undefined || read.isError),
  };
}
