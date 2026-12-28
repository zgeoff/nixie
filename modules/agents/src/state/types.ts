import type { ReadTx, WriteTx } from '@heynixie/kernel';
import type { VersionsTables } from '@heynixie/versions';

// The mapping of each agent to its actor, which never changes once written.
export interface IdentityRow {
  readonly agent_id: string;
  readonly actor_id: string;
  readonly is_original: number;
  readonly created_seq: number;
}

export type AgentsTables = VersionsTables<'agents', 'agent'> & {
  readonly agents_identities: IdentityRow;
};

export interface AgentsScope {
  readonly name: 'agents';
  readonly tables: AgentsTables;
  readonly subjects: 'agents.agent';
}

export type AgentsReadTx = ReadTx<AgentsScope>;

export type AgentsWriteTx = WriteTx<AgentsScope>;
