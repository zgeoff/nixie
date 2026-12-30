import type { WiredRead } from '@heynixie/kernel';
import type { ModelsOptions } from '@heynixie/models';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

type ReadAccess = NonNullable<ModelsOptions<never>['readAgentModelAccess']>;

interface ModelAccess {
  readonly ownerID: string;
  readonly registry: ReturnType<typeof buildNixieAgents>;
}

export function buildAgentModelAccess(readAccess: () => ModelAccess): ReadAccess {
  return readAgentModelAccess.bind(null, readAccess);
}

async function readAgentModelAccess(
  readAccess: () => ModelAccess,
  wired: WiredRead,
  target: Parameters<ReadAccess>[1],
  models: Parameters<ReadAccess>[2],
): ReturnType<ReadAccess> {
  const access = readAccess();

  if (!readAgentsInstalled(wired)) {
    return null;
  }

  const registry = access.registry;
  const isOwner = target.actor.id === access.ownerID;
  const caller = isOwner ? null : await registry.readByActor(wired, target.actor.id);

  if (!isOwner && caller?.kind !== 'active') {
    return null;
  }

  const agentID =
    target.agentID ??
    (caller?.kind === 'active' ? caller.identity.agentID : await registry.readDefault(wired));

  if (agentID === null) {
    return null;
  }

  const worker = await registry.resolveWorker(wired, agentID);

  return worker.kind === 'active' ? new Set(Object.keys(models)) : null;
}
