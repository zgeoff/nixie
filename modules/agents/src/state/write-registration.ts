import type { VersionsResult } from '@heynixie/versions';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import type { AgentVersions } from './create-agent-versions.ts';
import type { AgentsWriteTx } from './types.ts';

export interface Registration {
  readonly body: AgentBody;
  readonly identity: {
    readonly actorID: string;
    readonly isOriginal: boolean;
    readonly clonedFrom: string | null;
    readonly lifetimeID: string | null;
  };
}

// One event holds the agent and its actor, so neither commits without the other.
export function writeRegistration(
  tx: AgentsWriteTx,
  versions: AgentVersions,
  registration: Registration,
): Promise<VersionsResult<AgentBody>> {
  return versions.write(tx, registration.body, { clear: { ...registration.identity } });
}
