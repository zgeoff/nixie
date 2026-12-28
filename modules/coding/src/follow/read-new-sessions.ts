import type { WorkerContext } from '@heynixie/kernel';
import { CODING_KINDS } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readFollowed } from '../state/read-followed.ts';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope, SessionRow, TrailEvent } from '../types.ts';
import { pickHeldCursor } from './pick-held-cursor.ts';
import { readSharedEvents } from './read-shared-events.ts';
import { readTrailPage } from './read-trail-page.ts';
import type { TrailPlace } from './types.ts';
import { writeTrailEvents } from './write-trail-events.ts';
import { writeTrailPlace } from './write-trail-place.ts';

type Context = WorkerContext<CodingScope>;

interface Round {
  readonly serviceID: string;
  readonly followed: readonly SessionRow[];

  // The place in the shared trail that is held in memory.
  readonly place: TrailPlace | null;
}

export interface NewSessionsRead {
  readonly place: TrailPlace | null;

  // The service's IDs of the sessions that the shared trail named on the way.
  readonly named: ReadonlySet<string>;
}

// Reads each newly followed session's own events from the place that its start took. The shared trail
// is first read to its end and its place saved, so neither this round nor a later start reads what a
// session said before it was followed as its news.
export async function readNewSessions(
  context: Context,
  parts: CodingParts,
  round: Round,
): Promise<NewSessionsRead> {
  const fresh = round.followed.filter((session) => session.cursor !== null);
  const last = fresh.at(-1);

  const service = await context.read(readService);

  if (last === undefined || last.cursor === null || service?.serviceID !== round.serviceID) {
    return { place: round.place, named: new Set() };
  }

  const isAlone = service.cursor === null || fresh.length === round.followed.length;
  const from = pickHeldCursor(service, round.place) ?? service.cursor;

  // Nothing else is followed yet, so the shared trail starts where the last of them did.
  const shared =
    isAlone || from === null
      ? { endCursor: last.cursor, named: new Set<string>() }
      : await readSharedEvents(context, parts, round.serviceID, from);

  const cursor = shared.endCursor;

  if (cursor === null) {
    return { place: round.place, named: shared.named };
  }

  await context.write(async (tx) => {
    const current = await readService(tx);

    if (current?.serviceID === round.serviceID && current.cursor !== cursor) {
      await writeTrailPlace(tx, round.serviceID, cursor);
    }
  });

  for (const session of fresh) {
    await readNewSession(context, parts, session);
  }

  return {
    place: {
      serviceID: round.serviceID,
      cursor,
      savedCursor: cursor,
      savedAtMs: context.atMs,
    },
    named: shared.named,
  };
}

async function readNewSession(
  context: Context,
  parts: CodingParts,
  session: SessionRow,
): Promise<void> {
  const events: TrailEvent[] = [];
  let cursor = session.cursor;

  while (cursor !== null && !context.closing.aborted) {
    const page = await readTrailPage(context, parts, { cursor, waitMs: 0 });

    events.push(...page.events.filter((event) => event.sessionID === session.external_id));

    cursor = page.events.length === 0 ? null : page.cursor;
  }

  if (cursor !== null) {
    return;
  }

  await context.write(async (tx) => {
    const followed = await readFollowed(tx);

    const current = followed.find((row) => row.session_id === session.session_id);

    if (current !== undefined) {
      await writeTrailEvents(tx, current, events);

      await writeCodingEvent(tx, {
        kind: CODING_KINDS.caughtUp,
        sessionID: current.session_id,
        clear: {},
      });
    }
  });
}
