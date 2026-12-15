import type { ActionConnector } from '@heynixie/connectors/connector';
import invariant from 'tiny-invariant';

export function mergeConnectors(...groups: readonly ReadonlyMap<string, ActionConnector>[]) {
  const connectors = new Map<string, ActionConnector>();

  for (const group of groups) {
    for (const [name, connector] of group) {
      invariant(!connectors.has(name), `two connectors handle ${name}`);

      connectors.set(name, connector);
    }
  }

  return connectors;
}
