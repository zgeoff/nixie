import type { ReadTx, WriteTx } from '@heynixie/kernel';
import type { VersionsTables } from '@heynixie/versions';

// Each agent keeps its actor. Narrowing a grant replaces the lifetime.
export interface IdentityRow {
  readonly agent_id: string;
  readonly actor_id: string;
  readonly is_original: number;
  readonly created_seq: number;

  readonly lifetime_id: string | null;
  readonly lifetime_seq: number | null;
}

export type AgentsTables = VersionsTables<'agents', 'agent'> & {
  readonly agents_identities: IdentityRow;
  readonly agents_default: { readonly slot: number; readonly agent_id: string };
};

export interface AgentsScope {
  readonly name: 'agents';
  readonly tables: AgentsTables;
  readonly subjects: 'agents.agent' | 'agents.lifetime';
}

export type AgentsReadTx = ReadTx<AgentsScope>;

export type AgentsWriteTx = WriteTx<AgentsScope>;
