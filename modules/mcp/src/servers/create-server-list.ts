import type { MemoryProjection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { MCP_KINDS } from '../constants.ts';
import type { ConnectedServer, ServerAddress } from '../types.ts';
import type { ServerTimes } from './collect-listings.ts';
import { parseHealthChanged } from './parse-health-changed.ts';
import { parseListed } from './parse-listed.ts';
import { parseServerFacts } from './parse-server-facts.ts';
import { parseSignInBegan } from './parse-sign-in-began.ts';
import { parseSignInFound } from './parse-sign-in-found.ts';
import { parseSignedIn } from './parse-signed-in.ts';

export interface ServerList {
  readonly projection: MemoryProjection;
  readonly list: () => readonly ConnectedServer[];
  readonly findByID: (id: string) => ConnectedServer | null;
  readonly findNamed: (name: string) => ConnectedServer | null;

  // Where the server that had this name last was as the user disconnected it, or null when none had it.
  readonly findLeftAddress: (name: string) => ServerAddress | null;

  // When each server was asked last, by its ID, kept by whoever asks. A restart asks each again, and so
  // does a change of the server or its sign-in, which takes its entry away.
  readonly times: Map<string, ServerTimes>;

  // Calls the listener after each server that there is a new reason to ask at once.
  readonly onChanged: (listener: () => void) => void;
}

// The connected servers, kept in memory from the feature's own events.
export function createServerList(): ServerList {
  const held = new Map<string, ConnectedServer>();
  const times = new Map<string, ServerTimes>();
  const leftAddresses = new Map<string, ServerAddress>();

  const listeners: (() => void)[] = [];

  const keep = (server: ConnectedServer) => {
    held.set(server.id, server);
  };

  const askAgain = (id: string) => {
    times.delete(id);

    for (const listener of listeners) {
      listener();
    }
  };

  // An event can come after its server is gone, such as a listing that was under way.
  const change = (id: string, build: (server: ConnectedServer) => ConnectedServer) => {
    const before = held.get(id);

    if (before !== undefined) {
      keep(build(before));
    }
  };

  const list = () => [...held.values()];

  return {
    list,
    findByID: (id) => held.get(id) ?? null,
    findNamed: (name) => list().find((server) => server.name === name) ?? null,
    findLeftAddress: (name) => leftAddresses.get(name) ?? null,
    times,
    onChanged: (listener) => {
      listeners.push(listener);
    },
    projection: {
      name: 'mcp.servers',
      kinds: Object.values(MCP_KINDS),
      apply: (event) => {
        const id = event.subject.id;

        match(event.kind)
          .with(MCP_KINDS.connected, (kind) => {
            keep({
              ...parseServerFacts(kind, event.data, null),
              id,
              listing: null,
              listingID: null,
              gone: [],
              keptAtMs: [],
              isUnhealthy: false,
            });

            askAgain(id);
          })
          .with(MCP_KINDS.changed, (kind) => {
            change(id, (server) => ({
              ...server,
              ...parseServerFacts(kind, event.data, server),
              keptAtMs: [],
              isUnhealthy: false,
            }));

            askAgain(id);
          })
          .with(MCP_KINDS.signInFound, () => {
            change(id, (server) => withSignIn(server, { site: parseSignInFound(event.data) }));
          })
          .with(MCP_KINDS.signInBegan, () => {
            change(id, (server) => withSignIn(server, { begun: parseSignInBegan(event.data) }));
          })
          .with(MCP_KINDS.signedIn, () => {
            const signedIn = parseSignedIn(event.data);

            change(id, (server) => ({
              ...withSignIn(server, { begun: null, tokenRef: signedIn.tokenRef, isEnded: false }),
              coveredBy: signedIn.actionID,
            }));

            askAgain(id);
          })
          .with(MCP_KINDS.signInEnded, () => {
            // The server did nothing wrong, so what it failed counts no more.
            times.delete(id);

            change(id, (server) => ({
              ...withSignIn(server, { isEnded: true }),
              isUnhealthy: false,
            }));
          })
          .with(MCP_KINDS.listed, () => {
            const { serverID, gone, keptAtMs, ...listing } = parseListed(event.data);

            change(serverID, (server) => ({ ...server, listing, listingID: id, gone, keptAtMs }));
          })
          .with(MCP_KINDS.healthChanged, () => {
            change(id, (server) => ({
              ...server,
              isUnhealthy: parseHealthChanged(event.data).isUnhealthy,
            }));
          })
          .with(MCP_KINDS.disconnected, () => {
            const server = held.get(id);

            if (server !== undefined) {
              leftAddresses.set(server.name, server.address);
            }

            held.delete(id);
            times.delete(id);
          })
          .otherwise(() => {});
      },

      // A listing that lost its words has no entry here, and the one that took its place holds the tools.
      forget: (event) => {
        held.delete(event.subject.id);
        times.delete(event.subject.id);
      },
      clear: () => {
        held.clear();
        times.clear();
        leftAddresses.clear();
      },
    },
  };
}

function withSignIn(
  server: ConnectedServer,
  changed: Partial<ConnectedServer['access']>,
): ConnectedServer {
  return { ...server, access: { ...server.access, ...changed } };
}
