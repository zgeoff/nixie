import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import type { AgentRead } from '../types.ts';
import type { AgentVersions } from './create-agent-versions.ts';
import { toAgentRead } from './to-agent-read.ts';
import type { AgentReadOptions } from './to-agent-read.ts';
import { toInstalledRead } from './to-installed-read.ts';
import type { AgentsReadTx, IdentityRow } from './types.ts';

export interface AgentReadParts {
  readonly versions: AgentVersions;
  readonly options: AgentReadOptions;
}

export type AgentSelection =
  | { readonly kind: 'all' }
  | { readonly kind: 'agent'; readonly agentID: string }
  | { readonly kind: 'actor'; readonly actorID: string }
  | { readonly kind: 'lifetimes'; readonly lifetimeIDs: readonly string[] };

export interface StoredAgent {
  readonly row: IdentityRow;
  readonly read: AgentRead;

  // the current version's body, retired agents' too, or null when it can't be read
  readonly body: AgentBody | null;
  readonly version: number | null;
}

// The registered agents selected, the first registered first.
export async function readAgents(
  tx: AgentsReadTx,
  parts: AgentReadParts,
  selection: AgentSelection,
): Promise<readonly StoredAgent[]> {
  const registered = tx.db.selectFrom('agents_identities').selectAll().orderBy('created_seq');

  const selected = match(selection)
    .with({ kind: 'all' }, () => registered)
    .with({ kind: 'agent' }, (one) => registered.where('agent_id', '=', one.agentID))
    .with({ kind: 'actor' }, (one) => registered.where('actor_id', '=', one.actorID))
    .with({ kind: 'lifetimes' }, (some) => registered.where('lifetime_id', 'in', some.lifetimeIDs))
    .exhaustive();

  const rows = await selected.execute();

  const reads = await parts.versions.readMany(
    tx,
    rows.map((row) => ({ type: AGENT_SUBJECT_TYPE, id: row.agent_id })),
  );

  return rows.map((row, index) => {
    const stored = reads[index];

    invariant(stored !== undefined, 'a batch holds a read for each item it was given');

    const read = toInstalledRead(row, stored, parts.options.originalActor);

    return {
      row,
      read: toAgentRead(row, read, parts.options),
      body: read.kind === 'found' ? read.item.body : null,
      version: read.kind === 'found' ? read.item.version : null,
    };
  });
}
