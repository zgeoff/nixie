import type { NextWake, WorkerContext } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { readFollowed } from '../state/read-followed.ts';
import { readService } from '../state/read-service.ts';
import { writeTold } from '../telling/write-told.ts';
import type { CodingParts, CodingScope, SessionRow, TrailPage } from '../types.ts';
import { readNewSessions } from './read-new-sessions.ts';
import { readStates } from './read-states.ts';
import { readTrailPage } from './read-trail-page.ts';
import { writePage } from './write-page.ts';

type Context = WorkerContext<CodingScope>;

export interface Follower {
  readonly follow: (context: Context) => Promise<NextWake>;
}

// The service holds one read of the trail open for this long, which is under the time after which
// nixie cuts off a silent request.
const TRAIL_WAIT_MS = 25_000;

// A quiet trail can hide an end.
const STATE_STANDS_MS = 60_000;

// Follows every session over one read of the service's trail. It holds in memory when it last looked
// at each session, so a start of nixie looks at each one before it tells anything about it.
export function createFollower(parts: CodingParts): Follower {
  const lookedAtMs = new Map<string, number>();

  const runRound = async (
    context: Context,
    serviceID: string,
    followed: readonly SessionRow[],
  ): Promise<boolean> => {
    await readNewSessions(context, parts, followed);

    const page = await readTrail(context, parts, pickWaitMs(context, followed));

    const named = new Set(page.events.map((event) => event.sessionID));

    const due = followed.filter(
      (session) =>
        named.has(session.external_id ?? '') ||
        getStandsForMs(session.session_id, context.atMs) <= 0,
    );

    const states = await readStates(context, parts, due);

    await context.write((tx) => writePage(tx, serviceID, page, states));

    for (const session of due) {
      lookedAtMs.set(session.session_id, context.atMs);
    }

    return page.events.length > 0;
  };

  const getStandsForMs = (sessionID: string, atMs: number): number =>
    (lookedAtMs.get(sessionID) ?? Number.NEGATIVE_INFINITY) + STATE_STANDS_MS - atMs;

  const pickWaitMs = (context: Context, followed: readonly SessionRow[]): number =>
    Math.max(
      0,
      Math.min(
        TRAIL_WAIT_MS,
        ...followed.map((session) => getStandsForMs(session.session_id, context.atMs)),
      ),
    );

  return {
    follow: async (context) => {
      const read = await context.read(async (tx) => ({
        service: await readService(tx),
        followed: await readFollowed(tx),
      }));

      const canRead = parts.service !== null && read.followed.length > 0;

      const ids = new Set(read.followed.map((session) => session.session_id));

      for (const id of lookedAtMs.keys()) {
        if (!ids.has(id)) {
          lookedAtMs.delete(id);
        }
      }

      // Nothing about a session goes out before nixie has looked at it since it started.
      const canTell = (id: string) => !ids.has(id) || lookedAtMs.has(id);

      await tellDue(context, parts, canTell);

      // A round that failed still tells what is saved.
      const round =
        read.service !== null && canRead
          ? runRound(context, read.service.serviceID, read.followed)
          : Promise.resolve(false);

      const settled = await toSettledResult(round);

      await tellDue(context, parts, canTell);

      return settled.status === 'fulfilled'
        ? { nextAtMs: settled.value ? context.atMs : null, failures: [] }
        : { nextAtMs: null, failures: [settled.reason] };
    },
  };
}

async function readTrail(context: Context, parts: CodingParts, waitMs: number): Promise<TrailPage> {
  const service = await context.read(readService);

  // The service was disconnected while the round ran.
  if (service === null || service.cursor === null) {
    return { cursor: '', events: [] };
  }

  return readTrailPage(context, parts, { cursor: service.cursor, waitMs });
}

// Told before the read of the trail too, which can stay open for a while.
async function tellDue(
  context: Context,
  parts: CodingParts,
  canTell: (sessionID: string) => boolean,
): Promise<void> {
  const due = await context.read((tx) =>
    tx.db
      .selectFrom('coding_history')
      .select('session_id')
      .distinct()
      .where('telling', '=', 'due')
      .execute(),
  );

  if (due.some((row) => canTell(row.session_id))) {
    await context.write((tx) => writeTold(tx, parts, canTell));
  }
}
