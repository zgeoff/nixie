import type { ActionConnector } from '@heynixie/connectors/connector';

export function mergeConnectors(...groups: readonly ReadonlyMap<string, ActionConnector>[]) {
  const connectors = new Map<string, ActionConnector>();

  for (const group of groups) {
    for (const [name, connector] of group) {
      if (connectors.has(name)) {
        throw new Error(`two connectors handle ${name}`);
      }

      connectors.set(name, connector);
    }
  }

  return connectors;
}
