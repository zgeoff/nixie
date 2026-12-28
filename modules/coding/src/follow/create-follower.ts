import type { NextWake, WorkerContext } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { readFollowed } from '../state/read-followed.ts';
import { readService } from '../state/read-service.ts';
import { writeTold } from '../telling/write-told.ts';
import type { CodingParts, CodingScope, SessionRow } from '../types.ts';
import { readNewSessions } from './read-new-sessions.ts';
import { readStates } from './read-states.ts';
import { readTrail } from './read-trail.ts';
import type { TrailPlace } from './types.ts';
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

// The trail tells of every session of the service, so its place can move every second, and each save of
// it stays in the log for good.
const PLACE_STANDS_MS = 10 * 60_000;

// Follows every session over one read of the service's trail. It holds in memory when it last looked
// at each session, so a start of nixie looks at each one before it tells anything about it.
export function createFollower(parts: CodingParts): Follower {
  const lookedAtMs = new Map<string, number>();

  const trail: { place: TrailPlace | null } = { place: null };

  const runRound = async (
    context: Context,
    serviceID: string,
    followed: readonly SessionRow[],
  ): Promise<boolean> => {
    const caughtUp = await readNewSessions(context, parts, {
      serviceID,
      followed,
      place: trail.place,
    });

    trail.place = caughtUp.place;

    const read = await readTrail(context, parts, trail.place, pickWaitMs(context, followed));

    const page = read.page;
    const place = read.place;

    const named = new Set([...caughtUp.named, ...page.events.map((event) => event.sessionID)]);

    const due = followed.filter(
      (session) =>
        named.has(session.external_id ?? '') ||
        getStandsForMs(session.session_id, context.atMs) <= 0,
    );

    const states = await readStates(context, parts, due);

    const isPlaceDue = place === null || context.atMs - place.savedAtMs >= PLACE_STANDS_MS;

    await context.write((tx) => writePage(tx, serviceID, { page, states, isPlaceDue }));

    if (page.cursor !== '') {
      trail.place = isPlaceDue
        ? {
            serviceID,
            cursor: page.cursor,
            savedCursor: page.cursor,
            savedAtMs: context.atMs,
          }
        : { ...place, cursor: page.cursor };
    }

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
        read.service !== null && read.followed.length > 0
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
