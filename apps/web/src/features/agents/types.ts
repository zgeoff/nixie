import type { OutputOf } from '@heynixie/contract';

export type Agents = OutputOf<'agents.list'>;

export type ListedAgent = Agents['agents'][number];

export interface AgentSettings {
  readonly model: string | null;
  readonly memory: boolean;
  readonly tools: readonly string[];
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
  readonly tools: string;
  readonly accounts?: string | undefined;
  readonly skills?: string | undefined;
  readonly places?: string | undefined;
}
