import type { OperationName, OutputOf } from '@heynixie/contract';
import type { ReadAct } from '../../system/modules/types.ts';

export type Agents = OutputOf<'agents.list'>;

export type ListedAgent = Agents['agents'][number];

export interface AgentSettings {
  readonly model: string | null;
  readonly memory: boolean;
  readonly tools: readonly string[];

  // The agent has every tool, with each one added later.
  readonly usesDefaultTools?: true | undefined;
  readonly accounts?: readonly string[] | undefined;
  readonly skills?: readonly string[] | undefined;
  readonly places?: readonly string[] | undefined;
}

export interface AgentValues {
  readonly name: string;
  readonly persona: string;
  readonly instructions: string;
  readonly model: string;
  readonly memory: boolean;

  // Left undefined, the agent gets every tool.
  readonly tools?: string | undefined;
  readonly accounts?: string | undefined;
  readonly skills?: string | undefined;
  readonly places?: string | undefined;
}

export interface AccessChoice {
  readonly value: string;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly group?: string;
}

export interface AgentSource<Value> {
  readonly operation: OperationName;
  readonly read: (read: ReadAct) => Promise<Value>;
}

export interface AgentSources {
  readonly accounts?: AgentSource<readonly AccessChoice[]>;
  readonly places?: AgentSource<readonly AccessChoice[]>;
  readonly skills?: AgentSource<readonly AccessChoice[]>;
  readonly model?: AgentSource<string | null>;
  readonly instructionsPage?: string;
}

export interface AgentDirectory {
  readonly sources: AgentSources;
  readonly tools: readonly string[];
  readonly hasAllTools: boolean;
  readonly defaultModel: string;
  readonly instructionsPage?: string | undefined;
}
