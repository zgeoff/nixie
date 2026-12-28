import type { AgentRead } from '@heynixie/agents';
import { listNixieSurfaces } from '../../loop/list-nixie-surfaces.ts';
import { assembleNixie } from '../../start/assemble-nixie.ts';
import type { Nixie } from '../../start/assemble-nixie.ts';
import { buildNixieFeatures } from '../../start/build-nixie-features.ts';
import type { NixieFeatures } from '../../start/build-nixie-features.ts';
import { buildNixieTables } from '../../start/build-nixie-tables.ts';
import type { NixieTables } from '../../start/build-nixie-tables.ts';
import { makeNixieReach } from '../../start/make-nixie-reach.ts';
import { keepRows } from '../../start/test-utils/keep-rows.ts';
import type { Actors, NixieParts, UntypedFeature } from '../../start/types.ts';

// Today's standard distribution without the agents feature and its operations. It stands in for a
// release made before agents, whose own code a test can't run. That release ran its one chat as the
// assistant and kept no agent for it, so the chat here finds an agent only once it is open.
export function buildNixieBeforeAgents(actors: Actors, parts: NixieParts): Nixie {
  const built = buildNixieFeatures(
    actors,
    parts,
    makeNixieReach((): NixieTables => tables),
    listNixieSurfaces,
  );

  const features: [...NixieFeatures['features'], ...UntypedFeature[]] = [...built.features];

  features.splice(
    features.findIndex((feature) => feature.name === 'agents'),
    1,
  );

  const own = buildNixieTables(parts, features);

  const tables = {
    features: own.features,
    capabilities: keepRows(own.capabilities, isNotAgents),
    grantable: keepRows(own.grantable, isNotAgents),
  };

  const chat = { isOpen: false };

  const assistant: AgentRead = {
    kind: 'active',
    identity: {
      agentID: 'before-agents',
      actor: actors.assistant,
      isOriginal: true,
      lifetime: null,
    },
    profile: {
      name: actors.assistant.label,
      persona: null,
      instructions: null,
      model: null,
      sharedMemory: true,
      version: 1,
    },
    access: { kind: 'distribution' },
  };

  const readAssistant = (): Promise<AgentRead> => {
    const read: AgentRead = chat.isOpen ? assistant : { kind: 'missing' };

    return Promise.resolve(read);
  };

  // The chat reads the registry that was built, so its reads are replaced in place.
  Object.assign(built.assistant.agents, { readAgent: readAssistant, readByActor: readAssistant });

  const openConversation: typeof built.assistant.openConversation = async (host) => {
    await built.assistant.openConversation(host);

    chat.isOpen = true;
  };

  return assembleNixie(
    actors,
    parts,
    { ...built, assistant: { ...built.assistant, openConversation } },
    tables,
  );
}

function isNotAgents(name: string): boolean {
  return !name.startsWith('agents.');
}
