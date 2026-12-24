import type { Feature, MemoryProjection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { MCP_KINDS } from '../constants.ts';
import { buildServerFeature } from '../tools/build-server-feature.ts';
import type { ConnectedServer, Keys } from '../types.ts';
import { parseConnected } from './parse-connected.ts';
import { parseListed } from './parse-listed.ts';

export interface ServerList {
  readonly projection: MemoryProjection;
  readonly list: () => readonly ConnectedServer[];

  // Calls the listener after each server that is connected from now on.
  readonly onConnected: (listener: () => void) => void;

  // One for each server whose tools are listed, built once for each listing.
  readonly features: () => readonly Feature[];
}

interface Held {
  readonly server: ConnectedServer;
  readonly feature: Feature | null;
}

// The connected servers, kept in memory from the feature's own events.
export function createServerList(keys: Pick<Keys, 'seal'>): ServerList {
  const held = new Map<string, Held>();

  const listeners: (() => void)[] = [];

  return {
    list: () => [...held.values()].map((entry) => entry.server),
    onConnected: (listener) => {
      listeners.push(listener);
    },
    features: () =>
      [...held.values()].flatMap((entry) => (entry.feature === null ? [] : [entry.feature])),
    projection: {
      name: 'mcp.servers',
      kinds: Object.values(MCP_KINDS),
      apply: (event) => {
        const id = event.subject.id;

        match(event.kind)
          .with(MCP_KINDS.connected, () => {
            held.set(id, { server: parseConnected(id, event.data), feature: null });

            for (const listener of listeners) {
              listener();
            }
          })
          .with(MCP_KINDS.listed, () => {
            const before = held.get(id);

            // It can end while its tools are being listed.
            if (before !== undefined) {
              const server = { ...before.server, tools: parseListed(event.data) };

              held.set(id, { server, feature: buildServerFeature(server, keys) });
            }
          })
          .with(MCP_KINDS.disconnected, () => {
            held.delete(id);
          })
          .otherwise(() => {});
      },
      forget: (event) => {
        held.delete(event.subject.id);
      },
      clear: () => {
        held.clear();
      },
    },
  };
}
