import type { Clock, MemoryProjection } from '@heynixie/kernel';
import { waitUntil } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { isSameAddress } from '../address/is-same-address.ts';
import { MCP_KINDS } from '../constants.ts';
import type { CallAsk, ConnectedServer } from '../types.ts';
import type { ServerTimes } from './collect-listings.ts';
import { findTrouble } from './find-trouble.ts';
import { parseCallAsked } from './parse-call-asked.ts';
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

  // The origins on nixie's own machine that other work may reach. No server may be at one.
  readonly localOrigins: ReadonlySet<string>;

  // How the listings of each server went, by its ID. A restart asks each again, and so does a change of
  // the server or its sign-in, which takes its entry away.
  readonly times: ReadonlyMap<string, ServerTimes>;
  readonly noteTimes: (id: string, times: ServerTimes) => void;

  // What each call that waits last asked the user, by its action, also after a restart.
  readonly findAsk: (actionID: string) => CallAsk | null;

  // Calls the listener after each server that there is a new reason to ask at once.
  readonly onChanged: (listener: () => void) => void;

  // Comes back once a listing of the server worked, or once none can for now. False when the signal
  // ended the wait.
  readonly waitForListing: (id: string, clock: Clock, signal: AbortSignal) => Promise<boolean>;
}

// The connected servers, kept in memory from the feature's own events.
export function createServerList(localOrigins: ReadonlySet<string>): ServerList {
  const held = new Map<string, ConnectedServer>();
  const times = new Map<string, ServerTimes>();

  // By the action, with the server that the call goes to.
  const asks = new Map<string, { readonly serverID: string; readonly ask: CallAsk }>();

  const listeners: (() => void)[] = [];

  const waiting = new Set<() => void>();

  const keep = (server: ConnectedServer) => {
    held.set(server.id, server);
  };

  const wakeWaiting = () => {
    for (const wake of waiting) {
      wake();
    }
  };

  const askAgain = (id: string) => {
    times.delete(id);

    for (const listener of listeners) {
      listener();
    }

    wakeWaiting();
  };

  const remove = (id: string) => {
    held.delete(id);
    times.delete(id);

    // A call can end without a word once its server is gone.
    for (const [actionID, asked] of asks) {
      if (asked.serverID === id) {
        asks.delete(actionID);
      }
    }

    wakeWaiting();
  };

  // An event can come after its server is gone, such as a listing that was under way.
  const change = (id: string, build: (server: ConnectedServer) => ConnectedServer) => {
    const before = held.get(id);

    if (before !== undefined) {
      keep(build(before));
    }
  };

  const list = () => [...held.values()];
  const findByID = (id: string) => held.get(id) ?? null;

  return {
    list,
    findByID,
    findNamed: (name) => list().find((server) => server.name === name) ?? null,
    localOrigins,
    findAsk: (actionID) => asks.get(actionID)?.ask ?? null,
    times,
    noteTimes: (id, noted) => {
      times.set(id, noted);

      wakeWaiting();
    },
    onChanged: (listener) => {
      listeners.push(listener);
    },
    waitForListing: async (id, clock, signal) => {
      const waited = await waitUntil({
        read: () => {
          const server = findByID(id);

          return Promise.resolve(
            server === null ||
              typeof times.get(id)?.listedAtMs === 'number' ||
              findTrouble(server, times, clock.now()) !== null,
          );
        },
        isDone: (isOver) => isOver,
        onChange: (wake) => {
          waiting.add(wake);

          return () => {
            waiting.delete(wake);
          };
        },
        clock: {
          now: clock.now,
          sleep: (delayMs, ended) => clock.sleep(delayMs, ended ?? signal),
        },
        signal,
      });

      return waited.done;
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
              addressSeq: event.seq,
              listing: null,
              listingID: null,
              toolSeqs: new Map(),
              gone: [],
              isUnhealthy: false,
            });

            askAgain(id);
          })
          .with(MCP_KINDS.changed, (kind) => {
            change(id, (server) => {
              const facts = parseServerFacts(kind, event.data, server);
              const isMoved = !isSameAddress(server.address, facts.address);

              return {
                ...server,
                ...facts,
                addressSeq: isMoved ? event.seq : server.addressSeq,
                isUnhealthy: false,
              };
            });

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

            wakeWaiting();
          })
          .with(MCP_KINDS.listed, () => {
            const { serverID, gone, unchanged, ...listing } = parseListed(event.data);

            const kept = new Map(unchanged.map((tool) => [tool.name, tool.seq]));

            const toolSeqs = new Map(
              listing.tools.map((tool) => [tool.name, kept.get(tool.name) ?? event.seq]),
            );

            change(serverID, (server) => ({ ...server, listing, listingID: id, toolSeqs, gone }));
          })
          .with(MCP_KINDS.callAsked, () => {
            const asked = parseCallAsked(event.data);

            if (asked.ask === null) {
              asks.delete(asked.actionID);
            } else {
              asks.set(asked.actionID, { serverID: id, ask: asked.ask });
            }
          })
          .with(MCP_KINDS.healthChanged, () => {
            change(id, (server) => ({
              ...server,
              isUnhealthy: parseHealthChanged(event.data).isUnhealthy,
            }));
          })
          .with(MCP_KINDS.disconnected, () => {
            remove(id);
          })
          .otherwise(() => {});
      },

      // A listing that lost its words has no entry here, and the one that took its place holds the tools.
      forget: (event) => {
        remove(event.subject.id);
      },
      clear: () => {
        held.clear();
        times.clear();
        asks.clear();

        wakeWaiting();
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
