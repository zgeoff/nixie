import type { Actor } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { NixieHost } from '../start/open-nixie-host.ts';

export function getTestAgent(nixie: Pick<NixieHost, 'listAgents'>): Actor {
  const [created] = nixie.listAgents();

  invariant(created, 'the test installation created an agent');

  return { id: created.actorID, label: created.name };
}
