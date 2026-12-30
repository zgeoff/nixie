import type { AgentVersions } from '../state/create-agent-versions.ts';
import type { AgentsOptions } from '../types.ts';

// What the operations work through.
export interface AgentsParts {
  readonly versions: AgentVersions;
  readonly options: AgentsOptions;
}

// A new agent as asked for, with every choice made. tools holds tool names.
export interface AgentDraft {
  readonly name: string;
  readonly persona: string | null;
  readonly instructions: string | null;
  readonly model: string | null;
  readonly memory: boolean;
  readonly tools: readonly string[];
  readonly accounts?: readonly string[] | undefined;
  readonly skills?: readonly string[] | undefined;
  readonly places?: readonly string[] | undefined;
}
