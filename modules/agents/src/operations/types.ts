import type { AgentVersions } from '../state/create-agent-versions.ts';
import type { AgentsOptions } from '../types.ts';

// What the operations work through.
export interface AgentsParts {
  readonly versions: AgentVersions;
  readonly options: AgentsOptions;
}

// A new agent as asked for. tools holds tool names. With tools or memory undefined, the agent gets every
// tool, those that nixie gains later too, or the shared memory.
export interface AgentDraft {
  readonly name: string;
  readonly persona: string | null;
  readonly instructions: string | null;
  readonly model: string | null;
  readonly memory?: boolean | undefined;
  readonly tools?: readonly string[] | undefined;
  readonly accounts?: readonly string[] | undefined;
  readonly skills?: readonly string[] | undefined;
  readonly places?: readonly string[] | undefined;
}
