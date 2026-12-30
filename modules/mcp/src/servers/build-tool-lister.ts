import type { Clock, Reach, Worker, WorkerContext } from '@heynixie/kernel';
import { SecretRefusedError } from '@heynixie/secrets';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { toSettledResult } from '@zgeoff/std';
import { toServerContact } from '../address/to-server-contact.ts';
import { writeListing } from '../changes/write-listing.ts';
import type { ListingNews } from '../changes/write-listing.ts';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import { withLimit } from '../limit/with-limit.ts';
import type { ConnectedServer, MCPScope, ServerSecrets } from '../types.ts';
import { listTools } from '../wire/list-tools.ts';
import { UNHEALTHY_AFTER, buildListingRetry } from './build-listing-retry.ts';
import type { ListingRetry } from './build-listing-retry.ts';
import { buildServerLine } from './build-server-line.ts';
import { collectListings } from './collect-listings.ts';
import type { ServerList } from './create-server-list.ts';
import { isSignInNeeded } from './is-sign-in-needed.ts';
import { toReason } from './to-reason.ts';

export interface ToolListerParts {
  readonly list: ServerList;
  readonly secrets: ServerSecrets;
  readonly news: ListingNews;
  readonly clock: Clock;
  readonly listingMs: number;
}

// The longest that a timer holds. No server is due by the clock alone but one that failed, and a round
// gives the time of its next try.
const EVERY_MS = 2 ** 31 - 1;

// For a round that broke. A server that fails its listing has a wait of its own.
const BACK_OFF_MS = 60_000;

// Lists the tools of each server that is due: once nixie starts or it is connected or changed, as any
// work starts, and again after a failure. The user's own action stands in for their answer when the
// rules would ask about the place.
export function buildToolLister(parts: ToolListerParts): Worker<MCPScope> {
  const list = parts.list;
  const clock = parts.clock;

  // The servers that failed when the last round ended, which outlive a server that is gone since.
  const failing = new Set<string>();

  // A round reaches only the servers it named at its start. So one that is connected or changed since
  // ends the round, and the next lists it beside those that were cut short.
  const round: { servers: readonly ConnectedServer[]; changed: AbortController } = {
    servers: [],
    changed: new AbortController(),
  };

  list.onChanged(() => {
    round.changed.abort();
  });

  const listServer = async (
    context: WorkerContext<MCPScope>,
    server: ConnectedServer,
    signal: AbortSignal,
  ): Promise<void> => {
    const line = buildServerLine(server, context.network, parts.secrets);

    const listing = await withLimit(
      {
        clock,
        limitMs: parts.listingMs,
        signal,
        reason: `the server took more than ${parts.listingMs / 1000} seconds to list its tools`,
      },
      (limited) => listTools(line, server.name, limited),
    );

    await context.write(async (tx) => {
      const current = list.findByID(server.id);

      // A change of any server ends the round, so what answered is still at this address.
      if (current !== null && !signal.aborted) {
        await writeListing(tx, parts.news, current, listing);
      }
    });
  };

  const noteFailure = async (
    context: WorkerContext<MCPScope>,
    server: ConnectedServer,
    error: unknown,
  ): Promise<ListingRetry> => {
    const previous = list.times.get(server.id);
    const retry = buildListingRetry(previous?.retry ?? null, error, clock.now());

    list.noteTimes(server.id, { listedAtMs: previous?.listedAtMs ?? null, retry });

    if (retry.failures >= UNHEALTHY_AFTER && list.findByID(server.id)?.isUnhealthy === false) {
      await context.write((tx) =>
        tx.append({
          kind: MCP_KINDS.healthChanged,
          subject: { type: SERVER_SUBJECT_TYPE, id: server.id },
          payload: { isUnhealthy: true, reason: toReason(error) },
        }),
      );
    }

    return retry;
  };

  // Asks each server that is due at once, and one that falls due while another is still silent at its
  // own time.
  const listAll = async (context: WorkerContext<MCPScope>): Promise<readonly unknown[]> => {
    const cut = AbortSignal.any([context.signal, round.changed.signal]);
    const listings = collectListings(round.servers, list.times, clock.now());

    const underWay = new Set(listings.due);
    const idle = new AbortController();

    const failures: unknown[] = [];

    if (cut.aborted || underWay.size === 0) {
      return [];
    }

    const listOne = async (server: ConnectedServer): Promise<void> => {
      const asked = await toSettledResult(listServer(context, server, cut));

      underWay.delete(server);

      if (underWay.size === 0) {
        idle.abort();
      }

      // A listing that was cut short says nothing of the server.
      if (cut.aborted) {
        return;
      }

      if (
        asked.status === 'fulfilled' ||
        (server.access.keyRef === undefined && isSignInOver(asked.reason))
      ) {
        list.noteTimes(server.id, { listedAtMs: clock.now(), retry: null });

        return;
      }

      const retry = await noteFailure(context, server, asked.reason);

      failures.push(asked.reason);

      await listLater(server, retry.retryAtMs);
    };

    const listLater = async (server: ConnectedServer, atMs: number): Promise<void> => {
      const over = AbortSignal.any([cut, idle.signal]);

      await clock.sleep(atMs - clock.now(), over);

      if (!over.aborted) {
        underWay.add(server);

        await listOne(server);
      }
    };

    await Promise.all([
      ...listings.due.map((server) => listOne(server)),
      ...listings.later.map((entry) => listLater(entry.server, entry.atMs)),
    ]);

    return failures;
  };

  return {
    name: 'list-tools',
    everyMs: EVERY_MS,
    backOffMs: BACK_OFF_MS,

    // A server that the user connects during a pause still lists.
    runsWhileHeld: 'only-a-pause',
    wakesOn: {
      kinds: [
        MCP_KINDS.connected,
        MCP_KINDS.changed,
        MCP_KINDS.signedIn,
        MCP_KINDS.signInEnded,
        MCP_KINDS.disconnected,
      ],

      // The start of any work writes to its thread.
      subjectTypes: [THREAD_SUBJECT_TYPE],
    },
    reaches: () => {
      round.changed = new AbortController();

      const isAnyDue = collectListings(list.list(), list.times, clock.now()).due.length > 0;

      // Work starts often, and most rounds then find every listing fresh.
      round.servers = isAnyDue ? list.list().filter((server) => !isSignInNeeded(server)) : [];

      return round.servers.map((server) => buildReach(server));
    },
    work: async (context) => {
      const failures = await listAll(context);

      const retries = list.list().flatMap((server) => {
        const retry = list.times.get(server.id)?.retry ?? null;

        return retry === null ? [] : [{ id: server.id, retry }];
      });

      const leftIDs = new Set(retries.map((entry) => entry.id));

      const hasSettled = [...failing].some((id) => !leftIDs.has(id));

      failing.clear();

      for (const id of leftIDs) {
        failing.add(id);
      }

      // The reason that shows may be of a server that is listed or gone now, so one that keeps failing
      // gives its own.
      const lasting = hasSettled
        ? retries.filter((entry) => entry.retry.failures > 1).map((entry) => entry.retry.error)
        : [];

      return {
        nextAtMs: collectListings(list.list(), list.times, clock.now()).nextAtMs,
        failures: failures.length > 0 ? failures : lasting,
        isStillFailing: !hasSettled && retries.length > 0,
      };
    },
  };
}

// The sign-in site ended the sign-in, so the server did nothing wrong.
function isSignInOver(error: unknown): boolean {
  return error instanceof SecretRefusedError && (error.why === 'ended' || error.why === 'missing');
}

function buildReach(server: ConnectedServer): Reach {
  const contact = toServerContact(server.address);
  const place = typeof contact === 'string' ? { origin: contact } : contact;

  return server.coveredBy === null ? place : Object.assign(place, { coveredBy: server.coveredBy });
}
