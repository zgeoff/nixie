import type { Clock, Worker, WorkerContext } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ConnectedServer, Keys, MCPScope } from '../types.ts';
import { listTools } from '../wire/list-tools.ts';
import { buildListingRetry } from './build-listing-retry.ts';
import type { ListingRetry } from './build-listing-retry.ts';
import { collectListings } from './collect-listings.ts';
import type { ServerList } from './create-server-list.ts';

const EVERY_MS = 60 * 60_000;

// For a round that broke. A server that fails its listing has a wait of its own.
const BACK_OFF_MS = 60_000;

// Lists the tools of each server once, after it is connected. The user's own action stands in for
// their answer when the rules would ask about the place.
export function buildToolLister(
  list: ServerList,
  keys: Pick<Keys, 'seal'>,
  clock: Clock,
): Worker<MCPScope> {
  // In memory, so a restart asks each server again at once.
  const retries = new Map<string, ListingRetry>();

  // A round reaches only the servers it named at its start. So one that is connected since ends the
  // round, and the next lists it beside those that were cut short.
  const round = { servers: list.list(), connected: new AbortController() };

  list.onConnected(() => {
    round.connected.abort();
  });

  const listServer = async (
    context: WorkerContext<MCPScope>,
    server: ConnectedServer,
    ended: AbortSignal,
  ): Promise<void> => {
    if (ended.aborted) {
      return;
    }

    try {
      const line = {
        url: server.address.url,
        network: context.network,
        key: keys.seal(server.keyRef),
      };

      const tools = await withLimit(clock, ended, (signal) => listTools(line, signal));

      await context.write((tx) =>
        tx.append({
          kind: MCP_KINDS.listed,
          subject: { type: SERVER_SUBJECT_TYPE, id: server.connectionID },
          payload: { tools: [...tools] },
        }),
      );
    } catch (error) {
      // A listing that was cut short says nothing of the server.
      if (!ended.aborted) {
        const previous = retries.get(server.connectionID);

        retries.set(server.connectionID, buildListingRetry(previous, error, clock.now()));
      }
    }
  };

  return {
    name: 'list-tools',
    everyMs: EVERY_MS,
    backOffMs: BACK_OFF_MS,
    wakesOn: { kinds: [MCP_KINDS.connected] },
    reaches: () => {
      round.connected = new AbortController();

      round.servers = list.list().filter((server) => server.tools === null);

      return round.servers.map((server) => ({
        origin: server.address.origin,
        coveredBy: server.connectedBy,
      }));
    },
    work: async (context) => {
      const ended = AbortSignal.any([context.signal, round.connected.signal]);
      const listings = collectListings(round.servers, retries, clock.now());

      await Promise.all(listings.due.map((server) => listServer(context, server, ended)));

      const left = list.list().filter((server) => server.tools === null);

      const leftIDs = new Set(left.map((server) => server.connectionID));

      for (const connectionID of retries.keys()) {
        if (!leftIDs.has(connectionID)) {
          retries.delete(connectionID);
        }
      }

      const after = collectListings(left, retries, clock.now());

      return { nextAtMs: after.nextAtMs, failures: after.failures };
    },
  };
}

// How long one server may take over all the pages of its listing.
const LISTING_LIMIT_MS = 10_000;

// Aborts the work once its time is over, and stops the wait when the work ends first.
async function withLimit<T>(
  clock: Clock,
  ended: AbortSignal,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const done = new AbortController();
  const late = new AbortController();

  const abortLate = async () => {
    await clock.sleep(LISTING_LIMIT_MS, AbortSignal.any([ended, done.signal]));

    late.abort(new Error('the server took more than 10 seconds to list its tools'));
  };

  const waiting = toSettledResult(abortLate());

  try {
    return await work(AbortSignal.any([ended, late.signal]));
  } finally {
    done.abort();

    await waiting;
  }
}
